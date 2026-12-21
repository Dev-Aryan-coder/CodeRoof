import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeConfig } from '../../src/core/config';
import { ingest } from '../../src/core/ingest';
import { coderoofPaths } from '../../src/core/paths';
import { LedgerStore } from '../../src/core/store';
import { DEFAULT_CONFIG } from '../../src/core/types';

const FIXTURE = path.join(__dirname, '../fixtures/antigravity/transcript_full.jsonl');
const CONV = '6b2925ec-b836-490d-90e8-ce6df0fa1a3b';

let root: string;
let transcript: string;

function inboxLine(transcriptPath = transcript, conversationId = CONV) {
  return JSON.stringify({ v: 1, event: 'Stop', conversationId, transcriptPath, fullyIdle: true, ts: new Date().toISOString() }) + '\n';
}
const appendInbox = (s: string) => fs.appendFileSync(coderoofPaths(root).inbox, s);
const userStep = (i: number, text: string) =>
  JSON.stringify({ step_index: i, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>` });
const answerStep = (i: number, text: string) =>
  JSON.stringify({ step_index: i, source: 'MODEL', type: 'PLANNER_RESPONSE', content: text, output_tokens: 5 });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-'));
  writeConfig(root, DEFAULT_CONFIG);
  const tdir = path.join(root, 'brain', CONV);
  fs.mkdirSync(tdir, { recursive: true });
  transcript = path.join(tdir, 'transcript_full.jsonl');
  fs.copyFileSync(FIXTURE, transcript);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('ingest', () => {
  it('turns a Stop event into verbatim OPEN turns, including chat from before connecting', () => {
    appendInbox(inboxLine());
    const store = new LedgerStore(root).load();
    const res = ingest(root, store);
    expect(res.added).toBe(6);
    const t = store.get(`${CONV}:0`)!;
    expect(t.prompt).toBe('What is a REST API? Answer in 2 lines.');
    expect(t.status).toBe('OPEN');
    expect(t.source).toBe('pending');
    expect(fs.existsSync(coderoofPaths(root).ledger)).toBe(true);
  });

  it('never duplicates when the same events/transcript are read again', () => {
    appendInbox(inboxLine());
    appendInbox(inboxLine());
    const store = new LedgerStore(root).load();
    ingest(root, store);
    appendInbox(inboxLine());
    const res = ingest(root, store, { catchUp: true });
    expect(res.added).toBe(0);
    expect(store.all()).toHaveLength(6);
  });

  it('persists across reloads (ledger.json is the permanent copy)', () => {
    appendInbox(inboxLine());
    ingest(root, new LedgerStore(root).load());
    const reloaded = new LedgerStore(root).load();
    expect(reloaded.all()).toHaveLength(6);
    expect(reloaded.inboxOffset).toBe(fs.statSync(coderoofPaths(root).inbox).size);
  });

  it('picks up new turns appended to the transcript later', () => {
    appendInbox(inboxLine());
    const store = new LedgerStore(root).load();
    ingest(root, store);
    fs.appendFileSync(transcript, `${userStep(14, 'Add unit tests')}\n${answerStep(15, 'Here are the tests.')}\n`);
    appendInbox(inboxLine());
    const res = ingest(root, store);
    expect(res.added).toBe(1);
    expect(res.addedIds).toEqual([`${CONV}:14`]);
    expect(store.get(`${CONV}:14`)!.answer).toBe('Here are the tests.');
  });

  it('updates the answer of a turn that was still running, without touching its status', () => {
    fs.appendFileSync(transcript, `${userStep(14, 'Build it')}\n${answerStep(15, 'Working on it...')}\n`);
    appendInbox(inboxLine());
    const store = new LedgerStore(root).load();
    ingest(root, store);
    const id = `${CONV}:14`;
    // simulate the user marking it before the AI finished
    (store.get(id) as { status: string }).status = 'AGREED';
    fs.appendFileSync(transcript, `${answerStep(16, 'Done: built it.')}\n`);
    appendInbox(inboxLine());
    const res = ingest(root, store);
    expect(res.updated).toBe(1);
    expect(store.get(id)!.answer).toBe('Done: built it.');
    expect(store.get(id)!.status).toBe('AGREED');
  });

  it('filters out CodeRoof slash commands', () => {
    fs.appendFileSync(transcript, `${userStep(14, '/report_pdf')}\n${answerStep(15, 'Report saved.')}\n`);
    appendInbox(inboxLine());
    const store = new LedgerStore(root).load();
    const res = ingest(root, store);
    expect(res.skippedCommands).toBe(1);
    expect(store.get(`${CONV}:14`)).toBeUndefined();
  });

  it('moves bad inbox lines to pending.jsonl and ignores non-transcript paths', () => {
    appendInbox('not json\n');
    appendInbox(inboxLine('C:/Windows/system.ini'));
    const store = new LedgerStore(root).load();
    const res = ingest(root, store);
    expect(res.badLines).toBe(2);
    expect(store.all()).toHaveLength(0);
    expect(fs.readFileSync(coderoofPaths(root).pending, 'utf8').split('\n').filter(Boolean)).toHaveLength(2);
  });

  it('waits for a partial inbox line to be completed', () => {
    const line = inboxLine();
    appendInbox(line.slice(0, 20));
    const store = new LedgerStore(root).load();
    expect(ingest(root, store).added).toBe(0);
    appendInbox(line.slice(20));
    expect(ingest(root, store).added).toBe(6);
  });

  it('never records messages sent while paused, even after resuming (bug found in live test)', () => {
    appendInbox(inboxLine());
    const store = new LedgerStore(root).load();
    ingest(root, store);

    store.startPause('2030-01-01T10:00:00Z');
    // sent while paused — hook writes nothing, but it lands in Antigravity's transcript
    const step = (i: number, type: string, source: string, content: string, at: string) =>
      JSON.stringify({ step_index: i, source, type, content, created_at: at });
    fs.appendFileSync(transcript,
      step(14, 'USER_INPUT', 'USER_EXPLICIT', '<USER_REQUEST>\nwhat is mysql\n</USER_REQUEST>', '2030-01-01T10:00:30Z') + '\n' +
      step(15, 'PLANNER_RESPONSE', 'MODEL', 'MySQL is a database.', '2030-01-01T10:00:31Z') + '\n');
    store.endPause('2030-01-01T10:01:00Z');

    // after resuming
    fs.appendFileSync(transcript,
      step(16, 'USER_INPUT', 'USER_EXPLICIT', '<USER_REQUEST>\nwhat is sql\n</USER_REQUEST>', '2030-01-01T10:02:00Z') + '\n' +
      step(17, 'PLANNER_RESPONSE', 'MODEL', 'SQL is a language.', '2030-01-01T10:02:01Z') + '\n');
    appendInbox(inboxLine());

    const res = ingest(root, store, { catchUp: true });
    expect(res.added).toBe(1);
    expect(res.skippedPaused).toBe(1);
    expect(store.get(`${CONV}:14`)).toBeUndefined();
    expect(store.get(`${CONV}:16`)!.prompt).toBe('what is sql');

    // and it stays skipped on later syncs
    expect(ingest(root, store, { catchUp: true }).added).toBe(0);
  });

  it('pause periods survive a reload; an open pause covers everything after it', () => {
    const store = new LedgerStore(root).load();
    store.startPause('2030-01-01T10:00:00Z');
    store.startPause('2030-01-01T11:00:00Z'); // no-op, already paused
    store.save();
    const reloaded = new LedgerStore(root).load();
    expect(reloaded.wasPausedAt('2029-12-31T23:59:59Z')).toBe(false);
    expect(reloaded.wasPausedAt('2031-06-01T00:00:00Z')).toBe(true);
    reloaded.endPause('2030-01-01T12:00:00Z');
    expect(reloaded.wasPausedAt('2030-01-01T12:00:01Z')).toBe(false);
  });

  it('recovers from a corrupted ledger.json', () => {
    fs.writeFileSync(coderoofPaths(root).ledger, '{ broken');
    const store = new LedgerStore(root).load();
    expect(store.all()).toHaveLength(0);
    expect(fs.readdirSync(coderoofPaths(root).dir).some(f => f.startsWith('ledger.json.corrupt-'))).toBe(true);
  });
});
