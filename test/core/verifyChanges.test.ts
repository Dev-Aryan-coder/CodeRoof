// The Verifier knows what the answer really changed.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import { TurnFile } from '../../src/core/codeStore';
import { Turn } from '../../src/core/types';
import { verifyAnswer } from '../../src/core/verify';
import { changeNote, ranges } from '../../src/core/verify/changes';
import { extractClaims } from '../../src/core/verify/claims';

const tmp: string[] = [];
afterAll(() => { for (const d of tmp) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });
const T = '2026-12-26T10:00:00.000Z', KEY = 'sk-' + 'a1B2c3D4e5F6g7H8i9J0';
const OLD = "const port = 3000;\nfunction search(q) {\n  return q;\n}\nfunction oldLimit() { return 5; }\napp.get('/todos', list);\n";
const NOW = "const port = 3000;\nfunction search(q) {\n  return q.trim();\n}\nfunction login(user) { return check(user); }\napp.get('/todos', list);\n";
/** Files are older than the question, except those the answer wrote. */
function project(files: Record<string, string>, fresh: string[]): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cr changes ')); tmp.push(d);
  for (const [f, s] of Object.entries(files)) { const p = path.join(d, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); const t = new Date(Date.parse(T) + (fresh.includes(f) ? 60_000 : -60_000)); fs.utimesSync(p, t, t); }
  return d;
}
const f = (x: Partial<TurnFile>): TurnFile => ({ path: 'src/app.js', existed: true, before: OLD, after: NOW, edits: [], onlyEdits: false, ...x });
const NEW = f({ path: 'src/new.js', existed: false, before: null, after: 'x' });
const turn = (answer: string) => ({ id: 'a:1', answer, prompt: '', timestamp: T }) as Turn;
const FILES = { 'src/app.js': NOW, 'src/db.js': 'const db = 1;', 'src/new.js': 'x' };
const run = (answer: string, files: TurnFile[] | null = [f({})], fresh = ['src/app.js'], x = {}) => verifyAnswer(project(FILES, fresh), turn(answer), { files, ...x });
const one = async (...a: Parameters<typeof run>) => { const r = (await run(...a)).results; expect(r).toHaveLength(1); return { ...r[0], text: r[0].proof.map(p => p.text).join() }; };

describe('without AI', () => {
  it('"I did not touch x"', async () => {
    expect(await one('I did not touch `src/app.js`.')).toMatchObject({ verdict: 'wrong', by: 'program' });
    expect(await one('I did not touch `src/db.js`.')).toMatchObject({ verdict: 'supported' });
    expect(await one('I did not touch `src/db.js`.', [f({})], ['src/app.js', 'src/db.js'])).toMatchObject({ verdict: 'unknown' }); // a command, or the user
    expect(await one('I did not touch `src/app.js`.', [f({ after: OLD })])).toMatchObject({ verdict: 'supported' });
    expect(await one('I did not touch `src/app.js`.', [f({ before: null })])).toMatchObject({ verdict: 'unknown' });
    expect(await one('I did not touch `src/app.js`.', null)).toMatchObject({ verdict: 'unknown' });
  });
  it('"I only changed x"', async () => {
    const only = async (...a: Parameters<typeof run>) => (await run(...a)).results.find(r => r.claim.kind === 'only')!;
    expect(await only('I only changed `src/app.js`.')).toMatchObject({ verdict: 'supported' });
    expect(await only('I only changed `src/app.js`.', [f({}), NEW])).toMatchObject({ verdict: 'wrong', proof: [{ file: 'src/new.js' }] });
    expect(await only('I only changed `src/app.js`. The test is in `new.js`.', [f({}), NEW], ['src/app.js', 'src/new.js'])).toMatchObject({ verdict: 'supported' }); // it is named
    expect(await only('I only changed `src/app.js`.', [f({})], ['src/app.js', 'src/db.js'])).toMatchObject({ verdict: 'unknown' });
    expect(await only('No other files were changed.', [])).toMatchObject({ verdict: 'unknown' });
  });
  it('"Added x" when x was there before', async () => {
    expect(await one('Added `search()` to `src/app.js`.')).toMatchObject({ verdict: 'wrong', text: expect.stringContaining('line 2 before this answer') });
    expect(await one('Added `login()` to `src/app.js`.')).toMatchObject({ verdict: 'supported' });
    expect(await one('Added `search()` to `src/app.js`.', null)).toMatchObject({ verdict: 'supported' });
    expect(await one('Added GET /todos in `src/app.js`.')).toMatchObject({ verdict: 'wrong' });
    expect(await one('Added a new `GET /todos` handler to `src/app.js` that returns the list.')).toMatchObject({ verdict: 'wrong' });
    expect(await one('Added `search()` that looks through the titles in `src/app.js`.')).toMatchObject({ verdict: 'wrong' });
    // Something else is new here, not `search` itself.
    expect((await one('Added `search` validation to `src/app.js`.')).verdict).not.toBe('wrong');
    expect((await one('Added trimming to `search()` in `src/app.js`.')).verdict).not.toBe('wrong');
  });
  it('"Removed x": gone, or never there', async () => {
    expect(await one('Removed `oldLimit()` from `src/app.js`.')).toMatchObject({ verdict: 'supported', text: expect.stringContaining('line 5 before this answer') });
    expect(await one('Removed `neverThere()` from `src/app.js`.')).toMatchObject({ verdict: 'unknown' });
    expect(await one('Removed `search()` from `src/app.js`.')).toMatchObject({ verdict: 'wrong' });
  });
  it('"Created x" when the file was there', async () => {
    expect(await one('Created `src/app.js`.')).toMatchObject({ verdict: 'unknown', reason: expect.stringContaining('already there') });
    expect(await one('Created `src/new.js`.', [NEW])).toMatchObject({ verdict: 'supported' });
  });
  it('a key file that was written is named, its text never shown', async () => {
    const r = await one('I did not touch `.env`.', [f({ path: '.env', before: null, after: null })]);
    expect(r).toMatchObject({ verdict: 'unknown' }); expect(r.reason).toContain('wrote to this file');
  });
  it('sentences about a part of a file are not taken', () => {
    for (const s of ['I did not change the port in `src/app.js`.', 'The API in `src/app.js` stays unchanged.', 'I did not touch the `src/app.js` routes.', 'If you did not change `src/app.js`, start it.']) expect(extractClaims(s).filter(c => c.kind === 'untouched'), s).toEqual([]);
    expect(extractClaims('Files left intact: [a.js](file:///C:/p/src/a.js), `b.js` and c.js.', { root: 'C:/p' }).map(c => c.file)).toEqual(['src/a.js', 'b.js', 'c.js']);
    expect(extractClaims('Added `x()` to `a.js` without touching `b.js`.').map(c => c.kind)).toEqual(['untouched', 'symbol']);
  });
  it('hostile text stays fast', () => {
    const t = Date.now();
    for (const s of ['a.b'.repeat(60_000), 'did not touch ' + 'a.b, '.repeat(30_000), 'left '.repeat(30_000), 'only changed '.repeat(9000), 'no changes to ' + '`'.repeat(50_000)]) extractClaims(s);
    expect(Date.now() - t).toBeLessThan(1500);
  });
});

describe('what the AI gets', () => {
  it('new lines as numbers, old lines as code, secrets masked, long lists cut', () => {
    expect(ranges([1, 2, 3, 5, 9, 10])).toBe('1-3, 5, 9-10');
    const n = changeNote(f({ before: `a\nconst key = "${KEY}";\nb\n` }), 'a\nb\nc\n')!;
    expect(n.text).toContain('New lines now: 3.'); expect(n.text).toContain('old 2:'); expect(n.text).not.toContain(KEY); expect(n.gone).toEqual([2]);
    expect(changeNote(f({ before: 'old line of code\n'.repeat(900) }), 'x')!.text.length).toBeLessThan(4000);
    expect(changeNote(f({ before: null }), 'x')).toBeNull();
  });

  const ai = (reply: object, is: string) => {
    const seen: string[] = [];
    const fetchFn = (async (_u: string, init: RequestInit) => {
      const m = JSON.parse(String(init.body)).messages as { content: string }[]; seen.push(m[1].content);
      const second = /You compare statements/.test(m[0].content);
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ answers: [second ? { id: 'C1', is } : { id: 'C1', ...reply }] }) } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    return { seen, x: { ai: { baseUrl: 'http://localhost:9/v1', model: 'fake' }, fetchFn } };
  };
  const CLAIM = 'Replaced the old limit in `src/app.js` with a login check.';
  it('both readers see the change, and an old line can be the proof', async () => {
    const a = ai({ verdict: 'supported', file: 'src/app.js', old: true, line: 5, quote: 'function oldLimit() { return 5; }' }, 'true');
    const r = (await run(CLAIM, [f({})], ['src/app.js'], a.x)).results[0];
    expect(r).toMatchObject({ verdict: 'supported', by: 'ai' }); expect(r.proof[0].text).toContain('now gone');
    expect(a.seen).toHaveLength(2); for (const s of a.seen) expect(s).toContain('src/app.js: CHANGED by this answer. New lines now: 3, 5.');
  });
  it.each([
    ['a line that was never there', 'function rateLimit() { return 9; }'],
    ['a line that is still there', 'const port = 3000;'],
    ['too short', '}'],
  ])('old line refused: %s', async (_n, quote) => {
    const a = ai({ verdict: 'supported', file: 'src/app.js', old: true, line: 5, quote }, 'true');
    expect((await run(CLAIM, [f({})], ['src/app.js'], a.x)).results[0]).toMatchObject({ verdict: 'unknown', reason: expect.stringContaining('Not accepted') });
  });
  it('"added" and "now" cannot be proved with a line that was there before', async () => {
    const say = async (claim: string, line: number, quote: string) => (await run(claim, [f({})], ['src/app.js'], ai({ verdict: 'supported', file: 'src/app.js', line, quote }, 'true').x)).results[0];
    expect(await say('The port in `src/app.js` is now configurable.', 1, 'const port = 3000;')).toMatchObject({ verdict: 'unknown', reason: expect.stringContaining('already there') });
    expect(await say('The search in `src/app.js` now ignores spaces.', 3, 'return q.trim();')).toMatchObject({ verdict: 'supported' });
    expect(await say('The search in `src/app.js` now ignores spaces.', 2, 'function search(q) {\n  return q.trim();')).toMatchObject({ verdict: 'supported' });
    expect(await say('The server in `src/app.js` uses port 3000.', 1, 'const port = 3000;')).toMatchObject({ verdict: 'supported' }); // does not say that it is new
  });
  it('without known changes the question is the same as before', async () => {
    const a = ai({ verdict: 'unknown' }, 'true'); await run(CLAIM, null, [], a.x);
    expect(a.seen[0]).not.toMatch(/by this answer|read_changes|"old":true/);
  });
  it('"did not touch" is never a question for the AI', async () => {
    const a = ai({ verdict: 'supported', file: 'src/db.js', line: 1, quote: 'const db = 1;' }, 'true');
    expect((await run('I did not touch `src/db.js`.', [f({})], ['src/app.js', 'src/db.js'], a.x)).results[0]).toMatchObject({ verdict: 'unknown', by: 'program' });
  });
});
