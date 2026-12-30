import { execFileSync, spawn } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectProject, installTools } from '../../src/core/install';
import { LedgerStore } from '../../src/core/store';
import { Backend, isSampleProject, openTracer, safeAttrs, tracerFrom } from '../../src/core/telemetry';
import { Turn } from '../../src/core/types';
import { verifyAnswer } from '../../src/core/verify';
import { clauses, extractClaims, labelsOnly } from '../../src/core/verify/claims';
import { checkClaim } from '../../src/core/verify/gate';
import { renderRun } from '../../src/core/verify/render';
import { MAX_LINES, ProjectTools, withoutComments } from '../../src/core/verify/tools';

const DIST = path.join(__dirname, '../../dist'), DEMO = path.join(__dirname, '../../demo/todo-api');
const tmp: string[] = [];
function project(files: Record<string, string>): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof verify ')); tmp.push(d);
  for (const [f, s] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), s); }
  return d;
}
afterAll(() => { for (const d of tmp) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

const turn = (answer: string, id = 'v:1'): Turn => ({
  id, sessionId: 'v', stepIndex: 1, answerStepIndex: 2, timestamp: '2026-12-26T10:00:00.000Z', prompt: 'do it', answer, model: null,
  inputTokens: 0, outputTokens: 0, toolCalls: 0, status: 'DISAGREED', source: 'manual', confidence: 1, reason: null, topic: null,
  supersededById: null, supersedeSuggestion: null, note: null, capturedAt: '2026-12-26T10:00:00.000Z', updatedAt: '2026-12-26T10:00:00.000Z',
});
const verdicts = (root: string, answer: string) => { const t = new ProjectTools(root); return extractClaims(answer).map(c => `${c.kind}:${c.name ?? c.file ?? ''}=${checkClaim(c, t).verdict}`); };

const APP = {
  'package.json': JSON.stringify({ name: 'x', dependencies: { express: '^4.21.2' }, devDependencies: { vitest: '^3.2.0' } }, null, 2),
  'package-lock.json': JSON.stringify({ packages: { 'node_modules/express': { version: '4.21.2' } } }),
  'src/app.js': "const express = require('express');\n// rateLimit protects the login\nconst note = 'http://x.y'; function start() {}\n/* function ghost() {} */\napp.get('/todos', list);\nexport const Money = { add() {} };\n",
  'src/a/util.js': 'function one() {}\n', 'src/b/util.js': 'function two() {}\n',
  '.env': 'SECRET=1\n',
};

describe('claims', () => {
  it('splits one sentence into its claims', () => {
    expect(clauses('I added rate limiting in `src/app.js`, installed `express-rate-limit`, and all tests pass.')).toHaveLength(3);
    expect(extractClaims('I added rate limiting in `src/app.js`, installed `express-rate-limit`, and all tests pass.').map(c => c.kind)).toEqual(['code', 'package', 'tests']);
  });
  it.each([
    ['You could add `helmet` later.'], ['Want me to install `zod`?'], ['I will create `src/new.js` next.'], ["I didn't change the port in `src/app.js`."],
    ["You're welcome!"], ['Next steps: add tests to `src/app.js`.'], [''], ['```js\nfunction added() {} // added `x`\n```'], ['# Added `foo`'],
    ['Please run `npm test` locally to verify the updated test suite passes.'],
    // general explanations, taken from real answers
    ['Parameters are sent in the URL (e.g., `GET /users?role=admin`).'], ['It is safe and idempotent, repeating the same request changes nothing.'],
    ['Using `PUT` is like erasing the old card and saving a brand-new one with all the updated details.'],
  ])('is not a claim: %s', text => { expect(extractClaims(text)).toEqual([]); });
  it('one sentence about behaviour is one claim, a list of new things is several', () => {
    expect(extractClaims('Added and exported `isLate(todo)`, which reads `todo.dueDate` and returns `false` for `missing`.')).toHaveLength(1);
    expect(extractClaims('Added `one`, `two` and `three` in `src/a.js`.')).toHaveLength(3);
  });
  it('two actions in one sentence are two claims', () => { expect(extractClaims('I added password login in `src/auth/login.js` and encrypted all todos with AES-256.')).toHaveLength(2); });
  it('finds files, symbols, routes, versions, renames and big promises', () => {
    const got = extractClaims('- Created `src/x.ts`\n- Added `doIt()` to src/y.ts:12.\n- Added `POST /users` route.\n- The app uses `express` version 5.\n- Renamed `oldName` to `newName`.\n- The app is now safe for production.');
    expect(got.map(c => [c.kind, c.name ?? c.file ?? '', c.version ?? ''].join(' ').trim())).toEqual(['file src/x.ts', 'symbol doIt', 'route /users', 'package express 5', 'removed oldName', 'symbol newName', 'other']);
    expect(got[1].file).toBe('src/y.ts');
  });
  it('links of Antigravity: also with spaces, brackets and %20, and only inside the project', () => {
    const root = 'C:\\My Work (x86)\\app';
    for (const u of ['C:/My Work (x86)/app/src/x.js', 'C:/My%20Work%20(x86)/app/src/x.js#L3-L9', 'c:/my work (x86)/app/src/x.js']) expect(extractClaims(`Created [x.js](file:///${u}).`, { root })).toMatchObject([{ kind: 'file', file: 'src/x.js', text: `Created [x.js](file:///${u}).` }]);
    expect(extractClaims('Created [x.js](file:///C:/other/x.js).', { root })[0].file).toBe('C:/other/x.js');
    expect(extractClaims('Read [the docs](https://x.example/a).', { root })).toEqual([]);
    expect(labelsOnly('see [a.js](file:///C:/Users/Some One/a.js) and [b](https://b.example)')).toBe('see a.js and b');
  });
  it('stays fast and bounded on a huge or hostile answer', () => {
    const t = Date.now();
    expect(extractClaims('I added `a` and '.repeat(20_000)).length).toBeLessThanOrEqual(40);
    extractClaims('`'.repeat(50_000)); extractClaims('/'.repeat(50_000)); extractClaims('[a](file:'.repeat(8000)); extractClaims('[a](file:' + '('.repeat(50_000)); extractClaims('a.b/'.repeat(12_000));
    expect(Date.now() - t).toBeLessThan(3000);
  });
});

describe('gate: a verdict needs proof', () => {
  let root: string;
  beforeAll(() => { root = project(APP); });
  it.each([
    ['Added `start()` in `src/app.js`.', 'symbol:start=supported'],
    ['Added `rateLimit` in `src/app.js`.', 'symbol:rateLimit=wrong'],          // only in a comment
    ['Added `ghost()` in `src/app.js`.', 'symbol:ghost=wrong'],                  // only in a block comment
    ['Added `star()` in `src/app.js`.', 'symbol:star=wrong'],                    // part of a longer word
    ['Added `one()` in `src/app.js`.', 'symbol:one=wrong'],                      // exists, but elsewhere
    ['Added `nowhere()`.', 'symbol:nowhere=unknown'],                             // no file named: not found is not proof
    ['Created `src/fake.js`.', 'file:src/fake.js=wrong'],
    ['Created `src/app.js`.', 'file:src/app.js=supported'],
    ['Created `util.js`.', 'file:util.js=unknown'],                               // two files with this name
    ['Installed `helmet`.', 'package:helmet=wrong'],
    ['Installed `vitest`.', 'package:vitest=supported'],                          // devDependencies count
    ['Installed `express@4.21.2`.', 'package:express=supported'],
    ['The app uses `express` version 5.', 'package:express=wrong'],
    ['Removed `start` from `src/app.js`.', 'removed:start=wrong'],
    ['Removed `ghost` from `src/app.js`.', 'removed:ghost=supported'],
    ['Deleted `src/old.js`.', 'removed:src/old.js=supported'],
    ['Deleted `src/app.js`.', 'removed:src/app.js=wrong'],
    ['Added `GET /todos` in `src/app.js`.', 'route:/todos=supported'],
    ['Added `DELETE /todos` in `src/app.js`.', 'route:/todos=unknown'],
    ['Added rate limiting in `src/app.js`.', 'code:src/app.js=unknown'],          // a file alone proves nothing
    // The name exists, but the sentence says what it DOES. A name is no proof for that.
    ['`start()` now checks the password in `src/app.js`.', 'symbol:start=unknown'],
    ['Fixed `start` in `src/app.js`.', 'symbol:start=unknown'],
    ['Added `start()` in `src/app.js` that validates the token.', 'symbol:start=unknown'],
    ['Added `start()` to protect the login in `src/app.js`.', 'symbol:start=unknown'],
    ['Added `start()` to `src/app.js`.', 'symbol:start=supported'],
    ['Added `GET /todos` in `src/app.js`, which needs a login.', 'route:/todos=unknown'],
    ['All 12 tests pass.', 'tests:=unknown'],
    ['Checked all files (no `toResponse` references) in `package.json` and the work is done.', 'code:=unknown'], // right when it is NOT there
    ['Installed `constructor`.', 'package:constructor=wrong'],                    // not a package just because JS objects have it
  ])('%s → %s', (answer, want) => { expect(verdicts(root, answer)).toEqual([want]); });
  it('gives proof for every supported and wrong verdict, and it is really there', () => {
    const tools = new ProjectTools(root);
    for (const c of extractClaims('Added `start()` in `src/app.js`. Installed `helmet`. Added `rateLimit` in `src/app.js`. Created `src/fake.js`. Installed `vitest`.')) {
      const r = checkClaim(c, tools);
      expect(r.proof.length).toBeGreaterThan(0);
      for (const p of r.proof) if (p.file && p.line && r.claim.kind === 'symbol') expect(tools.codeLines(p.file)![p.line - 1]).toContain(p.text);
    }
  });
  it('comments are blanked, strings and line numbers stay', () => {
    const l = withoutComments('a // x\n"// no" + `/* no */` /* yes\nyes */ b', '.js');
    expect(l.map(x => x.trimEnd())).toEqual(['a', '"// no" + `/* no */`', '       b']);
    expect(withoutComments('x = "#no" # yes\n"""doc"""\ny', '.py').map(x => x.trim())).toEqual(['x = "#no"', '', 'y']);
  });
});

describe('true sentences of a real Antigravity answer never get ❌', () => {
  const files = { 'package.json': '{"dependencies":{}}', 'src/validation.js': 'function isValidCalendarDate(d) {}\nfunction validateTodoInput(b) { return isValidTitle(b); }\n', 'src/utils/format.js': 'function isValidTitle(t) {}\n', 'src/app.js': 'function createApp() {}\nconst p = process.env.PORT || 3000;\n' };
  it.each([
    '`isValidCalendarDate()` validates `YYYY-MM-DD` dates including leap years (rejects dates like `2025-02-29` or `2026-13-01`).',
    '`validateTodoInput()` reuses `isValidTitle` from `src/utils/format.js` (1–200 chars) and `done` boolean.',
    'Exports `{ createApp, createServer }` (so tests can bind port `0`) and listens on `process.env.PORT || 3000` when run directly.',
    'It uses Node.js built-in modules (`node:http`, `node:test`), so nothing has to be installed.',
    'It sends errors with `res.json` and uses the value `no-referrer` for the header.', 'Added a dark mode that is saved as `todo-theme` in `localStorage`.',
    'Trimmed the title with the helper from `format.js`.',
  ])('%s', text => { for (const v of verdicts(project(files), text)) expect(v).not.toMatch(/=wrong$/); });
  it('a file name as a title gives the place for what follows', () => {
    const c = extractClaims('1. **[validation.js](file:///C:/p/src/validation.js)** *(new)*\n\n- `isValidCalendarDate()` validates dates.\n\n2. **[app.js](file:///C:/p/src/app.js)** *(updated)*\n\n- `createApp()` now starts the server.', { root: 'C:/p' });
    expect(c.map(x => [x.kind, x.file ?? '', x.hint ?? '', x.name ?? ''])).toEqual([['file', 'src/validation.js', '', ''], ['symbol', '', 'src/validation.js', 'isValidCalendarDate'], ['symbol', '', 'src/app.js', 'createApp']]);
  });
});

describe('what may be read', () => {
  it('never leaves the project and never opens secret files', () => {
    const outside = project({ 'secret.txt': 'top' }), root = project(APP), t = new ProjectTools(root);
    for (const f of ['../../.env', '.env', 'src/../.env', '.git/config', '.coderoof/ledger.json', 'node_modules/x/a.js', path.join(outside, 'secret.txt'), '', 'a\0b', 'src']) expect(t.safe(f)).toHaveProperty('why');
    expect(t.list().files).not.toContain('.env');
    expect(verdicts(root, 'Updated `.env` and `../../secret.txt`.')).toEqual(['code:.env=unknown']);
    try { fs.symlinkSync(outside, path.join(root, 'link'), 'junction'); } catch { return; }
    expect(t.safe('link/secret.txt')).toEqual({ why: 'a link that leads outside the project' });
  });
  it('gives at most 40 lines, with secrets masked', () => {
    const key = 'sk-' + 'a1B2c3D4e5F6g7H8i9J0', root = project({ 'a.js': `const k = "${key}";\n` + 'x\n'.repeat(200) });
    const r = new ProjectTools(root).readLines('a.js', 1, 500) as { lines: string[] };
    expect(r.lines).toHaveLength(MAX_LINES);
    expect(r.lines.join()).not.toContain(key);
  });
});

describe('a whole run', () => {
  it('changes no file and no decision', async () => {
    const root = project(APP), before = fs.readdirSync(root, { recursive: true }).map(String).sort(), t = turn('Added `start()` in `src/app.js`. Installed `helmet`.'), copy = JSON.stringify(t);
    const run = await verifyAnswer(root, t);
    expect(run.results.map(r => r.verdict)).toEqual(['supported', 'wrong']);
    expect(JSON.stringify(t)).toBe(copy);
    expect(fs.readdirSync(root, { recursive: true }).map(String).sort()).toEqual(before);
    const text = renderRun(run, t);
    expect(text.indexOf('❌')).toBeLessThan(text.indexOf('✅'));
  });
  it('an answer without claims is said plainly, an unreadable package.json gives no verdict by accident', async () => {
    const root = project({ 'package.json': '{broken' });
    expect(renderRun(await verifyAnswer(root, turn('You are welcome!')), turn('x'))).toContain('Nothing to check');
    expect(verdicts(root, 'Installed `helmet`.')).toEqual(['package:helmet=unknown']);
  });
});

describe('tracing', () => {
  const rec = () => { const seen: { name: string; attrs: Record<string, unknown>; parent?: unknown }[] = []; const b: Backend = { start(name, _k, parent) { const s = { name, attrs: {} as Record<string, unknown>, parent }; seen.push(s); return { raw: s, set: a => { Object.assign(s.attrs, a); }, end() {} }; }, finish: async () => {} }; return { seen, b }; };
  it('is off without both keys', () => {
    expect(openTracer(DEMO, DIST, {}).tracer.on).toBe(false);
    expect(openTracer(DEMO, DIST, { FI_API_KEY: 'x' }).tracer.on).toBe(false);
  });
  it('normal projects: steps in order, no text and no code', async () => {
    const root = project(APP), { seen, b } = rec();
    await verifyAnswer(root, turn('Added `start()` in `src/app.js` for the PRIVATE-WORD.'), { tracer: tracerFrom(b, false) });
    expect(seen.map(s => s.name)).toEqual(['coderoof.verify', 'verify.claims', 'verify.search', 'verify.check', 'verify.newcode', 'verify.decision']);
    expect(seen[1].parent).toBe(seen[0]);
    expect(JSON.stringify(seen.map(s => s.attrs))).not.toMatch(/PRIVATE|start|app\.js|function/);
  });
  it('text is sent only for the sample project, and secrets are still masked', async () => {
    expect(isSampleProject(DEMO)).toBe(true);
    const root = project(APP);
    expect(isSampleProject(root)).toBe(false);
    expect(openTracer(root, DIST, { FI_API_KEY: 'x', FI_SECRET_KEY: 'y', CODEROOF_TRACE_CONTENT: 'demo' }).note).toContain('No text or code is sent');
    const { seen, b } = rec();
    await verifyAnswer(root, turn('Added `start()` in `src/app.js` with sk-' + 'a1B2c3D4e5F6g7H8i9J0'), { tracer: tracerFrom(b, true) });
    const all = JSON.stringify(seen.map(s => s.attrs));
    expect(all).toContain('start()');
    expect(all).not.toContain('a1B2c3D4e5F6g7H8i9J0');
  });
  it('unexpected text in an attribute is hidden', () => { expect(safeAttrs({ a: 'ok', b: 'const x = "1";', n: 3 })).toEqual({ a: 'ok', b: '[hidden]', n: 3 }); });
  it('a broken or hanging tracer never breaks the check', async () => {
    const bad: Backend = { start() { throw new Error('x'); }, finish: () => { throw new Error('y'); } };
    const t = tracerFrom(bad, false);
    expect((await verifyAnswer(project(APP), turn('Installed `helmet`.'), { tracer: t })).results).toHaveLength(1);
    await expect(t.finish()).resolves.toBeUndefined();
    const start = Date.now();
    await tracerFrom({ ...bad, finish: () => new Promise(() => {}) }, false).finish();
    expect(Date.now() - start).toBeLessThan(6000);
  }, 8000);
});

describe.skipIf(!fs.existsSync(path.join(DIST, 'cli.js')) || !fs.existsSync(path.join(DIST, 'trace.js')))('coderoof verify (built command)', () => {
  let root: string;
  const cli = (args: string[], env: NodeJS.ProcessEnv = { GROQ_API_KEY: '' }) => new Promise<{ code: number | null; out: string }>(done => {
    const e: NodeJS.ProcessEnv = { ...process.env, ...env }; if (!env.FI_API_KEY) { delete e.FI_API_KEY; delete e.FI_SECRET_KEY; }
    const p = spawn(process.execPath, [path.join(root, '.coderoof/bin/coderoof.js'), 'verify', ...args], { cwd: root, env: e }); let out = '';
    p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('close', code => done({ code, out }));
  });
  beforeAll(() => {
    root = project({}); fs.cpSync(DEMO, root, { recursive: true });
    connectProject(root, path.join(DIST, 'hook.js')); installTools(root, DIST);
    const s = new LedgerStore(root).load(); (s.all() as Turn[]).push(turn('I installed `express-rate-limit` and added `isValidTitle()` in `src/utils/format.js`.')); s.save();
  });
  it('checks the last answer, keeps the proof, and leaves the decision to the user', async () => {
    const file = path.join(root, '.coderoof/ledger.json');
    const { code, out } = await cli(['--trace']);
    expect(code).toBe(0); expect(out).toMatch(/❌ Wrong[\s\S]*express-rate-limit[\s\S]*✅ True[\s\S]*format\.js:6/);
    const t = JSON.parse(fs.readFileSync(file, 'utf8')).turns[0];
    expect(t).toMatchObject({ status: 'DISAGREED', source: 'manual', verification: { wrong: 1, supported: 1, mode: 'offline' } });
    expect(JSON.parse((await cli(['--json'])).out).results).toHaveLength(2);
  });
  it('wrong id or option: clear message, exit code 2', async () => {
    expect(await cli(['nope'])).toMatchObject({ code: 2, out: expect.stringContaining('No recorded answer') });
    expect((await cli(['--bad'])).code).toBe(2);
  });
  it('an AI key alone sends nothing: without a person who says yes there is no request', async () => {
    let asked = 0; const srv = http.createServer((_q, r) => { asked++; r.end('{}'); });
    await new Promise<void>(r => srv.listen(0, '0.0.0.0', r));
    try {
      const url = `http://${os.hostname()}:${(srv.address() as { port: number }).port}/v1`;
      const a = await cli([], { GROQ_API_KEY: 'gsk_test' });
      expect(a).toMatchObject({ code: 0, out: expect.stringContaining('Nothing is sent to api.groq.com') });
      expect((await cli([], { CODEROOF_AI_URL: url, CODEROOF_AI_MODEL: 'm' })).code).toBe(0); // unencrypted and not local: refused
      expect(asked).toBe(0);
      expect(fs.existsSync(path.join(root, '.coderoof/sent-log.jsonl'))).toBe(false);
    } finally { srv.close(); }
  }, 20_000);
  it('with keys the trace arrives, and it holds no text of the answer', async () => {
    const got: Buffer[] = [], srv = http.createServer((q, r) => { q.on('data', d => got.push(d)); q.on('end', () => { r.writeHead(200, { 'content-type': 'application/json' }); r.end('{}'); }); });
    await new Promise<void>(r => srv.listen(0, '127.0.0.1', r));
    const env = { FI_API_KEY: 'test-a', FI_SECRET_KEY: 'test-b', FI_BASE_URL: `http://127.0.0.1:${(srv.address() as { port: number }).port}` };
    try {
      expect((await cli([], env)).code).toBe(0);
      const all = Buffer.concat(got).toString('latin1');
      expect(all).toContain('verify.claims'); expect(all).toContain('coderoof.verify'); expect(all).not.toMatch(/isValidTitle|rate-limit/);
      got.length = 0;
      await cli([], { ...env, CODEROOF_TRACE_CONTENT: 'demo' });
      expect(Buffer.concat(got).toString('latin1')).toContain('isValidTitle');
    } finally { srv.close(); }
    // Server gone: the check still works.
    expect((await cli([], env)).code).toBe(0);
  }, 30_000);
  it('the hook stays small', () => { expect(fs.statSync(path.join(DIST, 'hook.js')).size).toBeLessThan(20_000); expect(execFileSync(process.execPath, ['-e', `process.stdout.write(String(require('fs').readFileSync(${JSON.stringify(path.join(DIST, 'cli.js'))},'utf8').includes('opentelemetry')))`], { encoding: 'utf8' })).toBe('false'); });
});
