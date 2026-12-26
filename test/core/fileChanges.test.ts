// Code answers: new files with their code, changed files with the lines out and in.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answerFiles, fileChanges } from '../../src/core/fileChanges';
import { DiffRow, lineDiff } from '../../src/core/lineDiff';
import { TranscriptStep } from '../../src/core/transcript';

let root: string, n: number, steps: TranscriptStep[];
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-code-')); n = 0; steps = []; });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const p = (rel: string) => path.join(root, rel);
const put = (rel: string, text: string) => { fs.mkdirSync(path.dirname(p(rel)), { recursive: true }); fs.writeFileSync(p(rel), text); };
const user = (at = new Date().toISOString()) => { steps.push({ step_index: n++, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: at, content: 'x' }); return n - 1; };
const say = () => steps.push({ step_index: n++, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: 'Done.' });
const call = (name: string, args: Record<string, unknown>, content = 'Created file.', status = 'DONE') => {
  steps.push({ step_index: n++, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: [{ name, args }] },
    { step_index: n++, source: 'MODEL', type: 'GENERIC', status, content: `Created At: x\nCompleted At: y\n${content}` });
};
const read = (rel: string, text: string, total?: number) => { const l = text.split('\n').length; call('read_file', { Path: p(rel) }, `Showing lines 1-${l} of ${total ?? l}\n${text}`); };
const write = (rel: string, Content: string, Overwrite = true) => call('write_file', { Path: p(rel), Content, Overwrite });
const edit = (rel: string, Target: string, Replacement: string, line = 1) => call('edit_file', { Path: p(rel), Target, Replacement }, `Made 1 replacement in ${p(rel)} starting at line ${line} (+1/-1 lines).`);
const short = (rows: DiffRow[]) => rows.map(r => r[0] + r[3]);

describe('line diff', () => {
  it('shows what went out and what came in, with line numbers', () => {
    expect(lineDiff('a\nb\nc\n', 'a\nB\nc\nd\n')).toEqual([[' ', 1, 1, 'a'], ['-', 2, null, 'b'], ['+', null, 2, 'B'], [' ', 3, 3, 'c'], ['+', null, 4, 'd']]);
  });
  it('leaves out far away lines, ignores Windows line ends, and is empty for equal text', () => {
    const a = Array.from({ length: 40 }, (_, i) => `l${i}`);
    const b = [...a]; b[20] = 'new';
    const rows = lineDiff(a.join('\n'), b.join('\r\n'));
    expect(rows.map(r => r[0]).join('')).toBe('@   -+   @');
    expect(lineDiff('a\r\nb\r\n', 'a\nb\n')).toEqual([]);
  });
  it('putting the diff together gives both texts back (random files)', () => {
    let seed = 7; const rnd = (k: number) => (seed = (seed * 48271) % 2147483647) % k;
    for (let t = 0; t < 300; t++) {
      const mk = () => Array.from({ length: rnd(9) }, () => 'abc'[rnd(3)]);
      const a = mk(), b = mk();
      const rows = lineDiff(a.join('\n'), b.join('\n')).filter(r => r[0] !== '@');
      if (!rows.length) { expect(a).toEqual(b); continue; }
      for (const [k, x, y, s] of rows) { if (k !== '+') expect(a[x! - 1]).toBe(s); if (k !== '-') expect(b[y! - 1]).toBe(s); }
      expect(b.length - a.length).toBe(rows.filter(r => r[0] === '+').length - rows.filter(r => r[0] === '-').length);
    }
  });
  it('a huge rewrite stays fast', () => {
    const mk = (c: string) => Array.from({ length: 20_000 }, (_, i) => c + i).join('\n');
    const t = Date.now();
    expect(lineDiff(mk('a'), mk('b'))).toHaveLength(40_000);
    expect(Date.now() - t).toBeLessThan(1500);
  });
});

describe('files of an answer', () => {
  it('a new file shows all its code', () => {
    const q = user(); put('src/a.js', 'one\ntwo\n'); write('src/a.js', 'one\ntwo\n'); say();
    const [f] = fileChanges(root, steps, q);
    expect(f).toMatchObject({ path: 'src/a.js', kind: 'new', added: 2, removed: 0, now: 'same', oldUnknown: false });
    expect(short(f.rows)).toEqual(['+one', '+two']);
  });
  it('an overwritten file the AI had read shows only the difference', () => {
    const q = user(); read('src/app.js', 'a\nb\nc'); write('src/app.js', 'a\nX\nc'); say();
    const [f] = fileChanges(root, steps, q);
    expect(f).toMatchObject({ kind: 'changed', added: 1, removed: 1, now: 'missing' });
    expect(short(f.rows)).toEqual([' a', '-b', '+X', ' c']);
  });
  it('several edits of one file become one difference', () => {
    const q = user(); read('a.js', 'a\nb\nc'); edit('a.js', 'b', 'B'); edit('a.js', 'c', 'C\nd'); say();
    expect(short(fileChanges(root, steps, q)[0].rows)).toEqual([' a', '-b', '-c', '+B', '+C', '+d']);
  });
  it('an edit without the full text shows the edited lines with their numbers', () => {
    const q = user(); edit('a.js', 'b', 'B', 41); say();
    expect(fileChanges(root, steps, q)[0]).toMatchObject({ kind: 'changed', oldUnknown: false, rows: [['-', 41, null, 'b'], ['+', null, 41, 'B']] });
  });
  it('a new file that is repaired in the same answer stays new, with the last text', () => {
    const q = user(); write('a.js', 'one\ntwo', false); edit('a.js', 'two', 'three'); say();
    const [f] = fileChanges(root, steps, q);
    expect(f.kind).toBe('new'); expect(short(f.rows)).toEqual(['+one', '+three']);
  });
  it('a file overwritten without reading: old by its date on the disk, and we say that the old text is unknown', () => {
    put('old.js', 'x'); const q = user(new Date(Date.now() + 60_000).toISOString()); write('old.js', 'y'); say();
    expect(fileChanges(root, steps, q)[0]).toMatchObject({ kind: 'changed', oldUnknown: true, now: 'different' });
    const q2 = user(); write('gone.js', 'y'); say();
    expect(fileChanges(root, steps, q2)[0]).toMatchObject({ kind: 'written', oldUnknown: false });
  });
  it('a partly read file is not taken for the whole file', () => {
    const q = user(); read('a.js', 'a\nb', 90); write('a.js', 'z'); say();
    expect(fileChanges(root, steps, q)[0]).toMatchObject({ kind: 'changed', oldUnknown: true, removed: 0 });
  });
  it('each answer has its own changes, compared with the answer before', () => {
    const q1 = user(); write('a.js', 'one', false); say();
    const q2 = user(); write('a.js', 'two'); say();
    const q3 = user(); say();
    expect(fileChanges(root, steps, q1)[0]).toMatchObject({ kind: 'new', added: 1 });
    expect(short(fileChanges(root, steps, q2)[0].rows)).toEqual(['-one', '+two']);
    expect(fileChanges(root, steps, q3)).toEqual([]);
  });
  it('a failed edit changes nothing', () => {
    const q = user(); read('a.js', 'a\nb'); call('edit_file', { Path: p('a.js'), Target: 'zz', Replacement: 'q' }, 'Encountered error', 'ERROR'); say();
    expect(fileChanges(root, steps, q)).toEqual([]);
  });
  it('several edits in one call, and the older tool names', () => {
    const q = user(); read('a.js', 'a\nb\nc');
    call('edit_file', { Path: p('a.js'), Edits: [{ Target: 'a', Replacement: '$&1' }, { Target: 'c', Replacement: 'C' }] }, 'Applied 2 edits');
    call('replace_file_content', { TargetFile: p('b.js'), TargetContent: 'x', ReplacementContent: 'y', StartLine: 5 }); say();
    const f = fileChanges(root, steps, q);
    expect(short(f[0].rows)).toEqual(['-a', '+$&1', ' b', '-c', '+C']);
    expect(f[1].rows).toEqual([['-', 5, null, 'x'], ['+', null, 5, 'y']]);
  });
  it('never shows key files, and leaves out files outside the project', () => {
    const q = user(); write('.env', 'API_KEY=verysecret'); call('write_file', { Path: path.join(root, '..', 'x.js'), Content: 'x' }); say();
    const f = fileChanges(root, steps, q);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ path: '.env', secret: true, rows: [] });
    expect(JSON.stringify(f)).not.toContain('verysecret');
  });
  it('very long files are cut, and say so', () => {
    const q = user(); write('big.js', 'x\n'.repeat(5000), false); write('wide.js', 'y'.repeat(9000), false); say();
    const f = fileChanges(root, steps, q);
    expect(f[0]).toMatchObject({ added: 5000, cut: 3000 }); expect(f[1].rows[0][3].length).toBeLessThan(600);
  });
  it('broken tool calls and a missing or strange log never crash', () => {
    const q = user(); call('edit_file', { Path: p('a.js'), Edits: [null, 5, { Target: 3 }] }); call('write_file', { Path: p('b.js') }); say();
    expect(() => fileChanges(root, steps, q)).not.toThrow();
    const ans = { id: 's:0', sessionId: 's', stepIndex: 0 };
    expect(answerFiles(root, ans, undefined)).toBeNull();
    expect(answerFiles(root, ans, p('transcript_full.jsonl'))).toBeNull();
    put('other.txt', '{}'); expect(answerFiles(root, ans, p('other.txt'))).toBeNull();
  });
});
