// Old and new code of an answer: kept on this computer, never key files, never without a limit.
import { execFileSync } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { beforeNotes, forgetAnswerCode, noteBefore, readAnswerCode, saveAnswerCode, tidyCode, TurnFile } from '../../src/core/codeStore';
import { writeConfig } from '../../src/core/config';
import { answerFiles, toChanges } from '../../src/core/fileChanges';
import { ingest } from '../../src/core/ingest';
import { connectProject, updateHooks } from '../../src/core/install';
import { coderoofPaths } from '../../src/core/paths';
import { LedgerStore } from '../../src/core/store';
import { DEFAULT_CONFIG } from '../../src/core/types';
import { handleHookPayload } from '../../src/hook/hookCore';

let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'cr store ')); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const p = (...r: string[]) => path.join(root, ...r);
const put = (rel: string, text: string) => { fs.mkdirSync(path.dirname(p(rel)), { recursive: true }); fs.writeFileSync(p(rel), text); };
const file = (x: Partial<TurnFile>): TurnFile => ({ path: 'a.js', existed: true, before: null, after: null, edits: [], onlyEdits: false, ...x });
const history = () => { const out: string[] = []; const walk = (d: string) => { for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) e.isDirectory() ? walk(path.join(d, e.name)) : out.push(path.join(d, e.name)); }; walk(p('.coderoof/history')); return out; };
const objects = () => history().filter(f => f.endsWith('.gz'));
const pre = (name: string, args: object, x: object = {}) => handleHookPayload({ hookEventName: 'PreToolUse', conversationId: 'c', transcriptPath: 'x', cwd: root, workspacePaths: [root], toolCall: { name, args: args as Record<string, unknown> }, ...x });

describe('the hook keeps the old text before the AI writes', () => {
  beforeEach(() => writeConfig(root, DEFAULT_CONFIG));
  it('existing file, new file, relative path', () => {
    put('src/a.js', 'old');
    expect(pre('write_file', { Path: p('src/a.js'), Content: 'new' })).toBe('kept');
    expect(pre('edit_file', { Path: 'src/a.js' })).toBe('kept');
    expect(pre('write_file', { Path: p('new.js') })).toBe('kept');
    const n = beforeNotes(root, 'c');
    expect(n.map(x => [x.file, x.existed, !!x.hash])).toEqual([['src/a.js', true, true], ['src/a.js', true, true], ['new.js', false, false]]);
    expect(objects()).toHaveLength(1);
  });
  it('leaves key files, files outside, own folders and other tools alone', () => {
    put('.env', 'SECRET=hidden1'); put('node_modules/x.js', 'x'); put('.git/config', 'x');
    for (const f of ['.env', '../out.js', 'node_modules/x.js', '.git/config', '.coderoof/config.json', 'server.key', '.env::$DATA']) expect(pre('write_file', { Path: f }), f).toBe('ignored-event');
    expect(pre('run_command', { CommandLine: 'x' })).toBe('ignored-event'); expect(pre('write_file', {})).toBe('ignored-event'); expect(pre('write_file', {}, { toolCall: undefined })).toBe('ignored-event');
    expect(history()).toEqual([]);
  });
  it('keeps nothing while recording is paused', () => {
    writeConfig(root, { ...DEFAULT_CONFIG, recording: false }); put('a.js', 'old');
    expect(pre('write_file', { Path: 'a.js' })).toBe('recording-off'); expect(history()).toEqual([]);
  });
  it('a huge or binary file is noted, but not copied', () => {
    put('big.js', 'x'.repeat(600 * 1024)); put('b.bin', 'a\0b');
    pre('write_file', { Path: 'big.js' }); pre('write_file', { Path: 'b.bin' });
    expect(beforeNotes(root, 'c').map(x => [x.existed, x.hash])).toEqual([[true, null], [true, null]]);
  });
  it('the built hook says {} and never fails, also with a broken store', () => {
    const run = (input: string) => execFileSync(process.execPath, [path.join(__dirname, '../../dist/hook.js')], { input, encoding: 'utf8' });
    const msg = JSON.stringify({ hookEventName: 'PreToolUse', conversationId: 'c', transcriptPath: 'x', cwd: root, workspacePaths: [root], toolCall: { name: 'write_file', args: { Path: 'a.js' } } });
    put('a.js', 'old'); fs.writeFileSync(p('.coderoof/history'), 'a file is in the way');
    expect(run(msg)).toBe('{}');
    fs.rmSync(p('.coderoof/history')); expect(run(msg)).toBe('{}'); expect(objects()).toHaveLength(1);
    expect(run('garbage')).toBe('');
  });
});

describe('hooks.json', () => {
  it('an older project gets the new hook, other hooks stay, a switched off hook stays off', () => {
    put('hook.js', ''); connectProject(root, p('hook.js'));
    const f = coderoofPaths(root).hooksJson, all = JSON.parse(fs.readFileSync(f, 'utf8'));
    expect(all.coderoof.PreToolUse[0]).toMatchObject({ matcher: 'write_file|edit_file', hooks: [{ type: 'command', timeout: 5 }] });
    delete all.coderoof.PreToolUse; all.coderoof.enabled = false; all.mine = { enabled: true }; fs.writeFileSync(f, JSON.stringify(all));
    expect(updateHooks(root)).toBe(true); expect(updateHooks(root)).toBe(false);
    const now = JSON.parse(fs.readFileSync(f, 'utf8'));
    expect(now.mine).toEqual({ enabled: true }); expect(now.coderoof.enabled).toBe(false); expect(now.coderoof.PreToolUse).toHaveLength(1);
    fs.writeFileSync(f, '{ oops'); expect(updateHooks(root)).toBe(false); expect(fs.readFileSync(f, 'utf8')).toBe('{ oops');
  });
});

describe('stored answers', () => {
  it('gives both texts back, stores equal text once, and git ignores the folder', () => {
    saveAnswerCode(root, 's:1', [file({ before: 'one ü\n', after: 'two\n' })]); saveAnswerCode(root, 's:2', [file({ before: 'two\n', after: 'one ü\n' })]);
    expect(readAnswerCode(root, 's:1')).toEqual([file({ before: 'one ü\n', after: 'two\n' })]);
    expect(objects()).toHaveLength(2); expect(fs.readFileSync(p('.coderoof/history/.gitignore'), 'utf8')).toBe('*\n');
    expect(readAnswerCode(root, 's:3')).toBeNull();
  });
  it('never holds the text of a key file', () => {
    saveAnswerCode(root, 's:1', [file({ path: '.env', before: 'SECRET=hidden1', after: 'SECRET=hidden2', edits: [{ from: 'hidden1', to: 'hidden2', all: false, line: 1 }] })]);
    expect(objects()).toEqual([]); expect(history().map(f => fs.readFileSync(f, 'utf8')).join()).not.toContain('hidden');
  });
  it('a damaged copy is not shown', () => {
    saveAnswerCode(root, 's:1', [file({ before: 'one', after: 'two' })]);
    fs.writeFileSync(objects()[0], 'broken'); expect(readAnswerCode(root, 's:1')).toBeNull();
  });
  it('deleting an answer deletes its code, but not what another answer needs', () => {
    saveAnswerCode(root, 's:1', [file({ before: 'one', after: 'two' })]); saveAnswerCode(root, 's:2', [file({ before: 'two', after: 'three' })]);
    forgetAnswerCode(root, 's:1');
    expect(readAnswerCode(root, 's:1')).toBeNull(); expect(readAnswerCode(root, 's:2')![0]).toMatchObject({ before: 'two', after: 'three' }); expect(objects()).toHaveLength(2);
  });
  it('stays under the limit: the oldest answers go first', () => {
    for (let i = 0; i < 6; i++) {
      saveAnswerCode(root, `s:${i}`, [file({ existed: false, after: crypto.randomBytes(5000).toString('hex') })]);
      const f = history().filter(x => x.endsWith('.json')).find(x => JSON.parse(fs.readFileSync(x, 'utf8')).id === `s:${i}`)!; fs.utimesSync(f, 1000 + i, 1000 + i);
    }
    const size = () => objects().reduce((n, f) => n + fs.statSync(f).size, 0), one = size() / 6;
    tidyCode(root, one * 3.5);
    expect(size()).toBeLessThanOrEqual(one * 3.5); expect([0, 1, 2, 3, 4, 5].map(i => !!readAnswerCode(root, `s:${i}`))).toEqual([false, false, false, true, true, true]);
  });
  it('old notes go after a week', () => {
    put('a.js', 'x'); noteBefore(root, 'c', p('a.js')); const f = history().find(x => x.endsWith('.jsonl'))!;
    fs.utimesSync(f, new Date(Date.now() - 9 * 86_400_000), new Date(Date.now() - 9 * 86_400_000)); for (const o of objects()) fs.utimesSync(o, 1000, 1000);
    tidyCode(root); expect(beforeNotes(root, 'c')).toEqual([]); expect(objects()).toEqual([]);
  });
});

describe('from the chat to the store', () => {
  const chat = (at: string) => {
    const log = p('brain/transcript_full.jsonl'), step = (o: object) => JSON.stringify(o);
    put('brain/transcript_full.jsonl', [
      step({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: at, content: 'change it' }),
      step({ step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: [{ name: 'write_file', args: { Path: p('a.js'), Content: 'new 1\nsame', Overwrite: true } }] }),
      step({ step_index: 2, source: 'MODEL', type: 'GENERIC', status: 'DONE', content: 'Created file.' }),
      step({ step_index: 3, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: 'Done.' })].join('\n') + '\n');
    fs.appendFileSync(coderoofPaths(root).inbox, JSON.stringify({ v: 1, event: 'Stop', conversationId: 's', transcriptPath: log, fullyIdle: true, ts: at }) + '\n');
    return log;
  };
  it('a file that was overwritten unread has its old code, also after the chat log is gone', () => {
    writeConfig(root, DEFAULT_CONFIG); put('a.js', 'old 1\nsame');
    const at = new Date().toISOString();
    noteBefore(root, 's', p('a.js')); put('a.js', 'new 1\nsame');
    const log = chat(at), store = new LedgerStore(root).load(), res = ingest(root, store);
    expect(res).toMatchObject({ savedCode: 1, errors: [] });
    fs.rmSync(log);
    const [c] = toChanges(root, answerFiles(root, store.get('s:0')!, log)!);
    expect(c).toMatchObject({ kind: 'changed', added: 1, removed: 1, oldUnknown: false, now: 'same' });
    expect(c.rows.map(r => r[0] + r[3])).toEqual(['-old 1', '+new 1', ' same']);
  });
  it('a note from another time does not count', () => {
    writeConfig(root, DEFAULT_CONFIG); put('a.js', 'very old'); noteBefore(root, 's', p('a.js'), new Date(Date.now() - 3_600_000));
    const log = chat(new Date().toISOString()), store = new LedgerStore(root).load(); ingest(root, store);
    expect(answerFiles(root, store.get('s:0')!, log)![0].before).toBeNull();
  });
  it('when the code cannot be stored, the answer is still recorded', () => {
    writeConfig(root, DEFAULT_CONFIG); fs.writeFileSync(p('.coderoof/history'), 'in the way');
    chat(new Date().toISOString()); const store = new LedgerStore(root).load(), res = ingest(root, store);
    expect(res.added).toBe(1); expect(res.errors.length).toBeGreaterThan(0);
  });
});
