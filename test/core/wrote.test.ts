// Files the AI wrote: read from its tool calls, shown under "Code answers".
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildDashboardState } from '../../src/core/dashboard';
import { ingest, projectFiles } from '../../src/core/ingest';
import { coderoofPaths } from '../../src/core/paths';
import { LedgerStore } from '../../src/core/store';
import { TranscriptStep, writtenFiles } from '../../src/core/transcript';

let root: string, log: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-wrote-'));
  log = path.join(root, 'brain', 'transcript_full.jsonl');
  fs.mkdirSync(path.dirname(log)); fs.mkdirSync(coderoofPaths(root).dir, { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const at = '2026-12-26T18:00:00Z';
const user = (i: number, text: string): TranscriptStep => ({ step_index: i, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: at, content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>` });
const calls = (i: number, ...c: [string, Record<string, unknown>][]): TranscriptStep => ({ step_index: i, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: c.map(([name, args]) => ({ name, args })) });
const done = (i: number, status = 'DONE'): TranscriptStep => ({ step_index: i, source: 'MODEL', type: 'GENERIC', status, content: 'x' });
const answer = (i: number, content: string): TranscriptStep => ({ step_index: i, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content });
const p = (rel: string) => path.join(root, rel);

const chat = () => [
  user(0, 'Make a todo app'),
  calls(1, ['read_file', { Path: p('README.md') }]), done(2),
  calls(3, ['update_steps', {}], ['write_file', { Path: p('src/auth.js') }], ['edit_file', { Path: p('src/app.js') }]), done(4), done(5), done(6, 'ERROR'),
  calls(7, ['edit_file', { Path: p('src/store.js') }]), done(8),
  answer(9, 'I built it.'),
  user(10, 'What is a cookie?'), answer(11, 'A small text the browser keeps for a website.'),
];
const write = (steps: TranscriptStep[]) => fs.writeFileSync(log, steps.map(s => JSON.stringify(s)).join('\n') + '\n');
const stop = () => fs.appendFileSync(coderoofPaths(root).inbox, JSON.stringify({ v: 1, event: 'Stop', conversationId: 's', transcriptPath: log, fullyIdle: true, ts: at }) + '\n');
const view = (store: LedgerStore) => buildDashboardState(store.all(), { project: 'x', recording: true, classifierMode: 'rules', classifierDescription: '', account: { signedIn: false, email: null, plan: null, used: null, limit: null, state: 'signed-out' }, sentToday: [] });

describe('files the AI wrote', () => {
  it('counts written and edited files, not read files and not failed edits', () => {
    expect(writtenFiles(chat().slice(1, 10))).toEqual([p('src/auth.js'), p('src/store.js')]);
  });
  it('knows the older tool names', () => {
    expect(writtenFiles([calls(1, ['write_to_file', { TargetFile: '"C:\\x\\a.js"' }], ['replace_file_content', { TargetFile: 'C:\\x\\b.js' }]), done(2), done(3)])).toEqual(['C:\\x\\a.js', 'C:\\x\\b.js']);
  });
  it('counts nothing when an error could belong to any call, or when no result came', () => {
    expect(writtenFiles([calls(1, ['write_file', { Path: 'a' }], ['write_file', { Path: 'b' }]), done(2, 'ERROR')])).toEqual([]);
    expect(writtenFiles([calls(1, ['write_file', { Path: 'a' }])])).toEqual([]);
  });
  it('survives broken tool calls', () => {
    expect(writtenFiles([{ ...calls(1), tool_calls: [null, 5, { name: 'write_file' }, { name: 'write_file', args: { Path: 7 } }] }, done(2)])).toEqual([]);
  });
  it('keeps only files of this project', () => {
    expect(projectFiles(root, [p('src/a.js'), path.join(root, '..', 'other', 'b.js'), p('.coderoof/x.json'), root])).toEqual(['src/a.js']);
  });
  it('the todo answer is a code answer, a plain question is not', () => {
    write(chat()); stop();
    const store = new LedgerStore(root).load();
    ingest(root, store);
    const s = view(store);
    expect(s.codeCount).toBe(1);
    expect(s.turns.find(t => t.prompt === 'Make a todo app')!.wrote).toEqual(['src/auth.js', 'src/store.js']);
    expect(s.turns.find(t => t.prompt.startsWith('What'))!.wrote).toEqual([]);
    expect(store.get('s:0')!.kind ?? null).toBeNull(); // it stays a normal answer for the reports
  });
  it('fills in answers recorded by an older version and keeps the user\'s decision', () => {
    write(chat()); stop();
    const store = new LedgerStore(root).load();
    ingest(root, store);
    for (const t of store.all()) { delete t.wrote; }
    store.get('s:0')!.status = 'AGREED'; store.get('s:0')!.note = 'mine';
    store.save();
    const again = new LedgerStore(root).load();
    ingest(root, again, { catchUp: true });
    expect(again.get('s:0')).toMatchObject({ wrote: ['src/auth.js', 'src/store.js'], status: 'AGREED', note: 'mine' });
    expect(new LedgerStore(root).load().get('s:0')!.wrote).toHaveLength(2);
    expect(again.all()).toHaveLength(2);
  });
  it('a short "ok" after which the AI wrote files is not small talk', () => {
    write([user(0, 'ok'), calls(1, ['write_file', { Path: p('a.js') }]), done(2), answer(3, 'Done.')]); stop();
    const store = new LedgerStore(root).load();
    ingest(root, store);
    expect(view(store).turns[0].chatter).toBe(false);
  });
});
