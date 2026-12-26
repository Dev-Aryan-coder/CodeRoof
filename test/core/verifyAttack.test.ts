// Phase 5: what a hostile project, a lying answer or a broken AI could try.
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import { pickFiles } from '../../src/core/codecheck/files';
import { redactSecrets } from '../../src/core/sanitizer';
import { LedgerStore } from '../../src/core/store';
import { Turn } from '../../src/core/types';
import { summarize, verifyAnswer } from '../../src/core/verify';
import { extractClaims, labelsOnly } from '../../src/core/verify/claims';
import { consentText } from '../../src/core/verify/consent';
import { renderRun } from '../../src/core/verify/render';
import { ProjectTools, withoutComments } from '../../src/core/verify/tools';

const tmp: string[] = [];
function project(files: Record<string, string>): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof attack ')); tmp.push(d);
  for (const [f, s] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), s); }
  return d;
}
afterAll(() => { for (const d of tmp) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const turn = (answer: string, x: Partial<Turn> = {}): Turn => ({ id: 'x:1', sessionId: 'x', stepIndex: 1, answerStepIndex: 2, timestamp: '2026-12-26T10:00:00.000Z', prompt: 'do it', answer, model: null, inputTokens: 0, outputTokens: 0, toolCalls: 0, status: 'OPEN', source: 'pending', confidence: null, reason: null, topic: null, supersededById: null, supersedeSuggestion: null, note: null, capturedAt: '2026-12-26T10:00:00.000Z', updatedAt: '', ...x });
const AI = { baseUrl: 'http://localhost:9/v1', model: 'fake' };
const ESC = String.fromCharCode(27);

describe('reading secret files with tricks of the file system', () => {
  it.each(['credentials.json::$DATA', 'credentials.json.', 'credentials.json ', 'CREDENTIALS.JSON', 'server.key::$DATA', 'SERVER.KEY', './x/../credentials.json', 'CREDEN~1.JSO', 'id_rsa', '.env.production', 'sub/.env::$DATA'])('%s is refused', name => {
    const root = project({ 'credentials.json': '{"a":"topsecret1"}', 'server.key': 'topsecret2', id_rsa: 'topsecret3', '.env.production': 'A=topsecret4', 'sub/.env': 'A=topsecret5', 'a.js': '' });
    const t = new ProjectTools(root);
    expect(t.safe(name)).toHaveProperty('why');
    expect(JSON.stringify(t.readLines(name))).not.toContain('topsecret');
    expect(t.codeLines(name)).toBeNull();
  });
});

describe('keys that must never be sent', () => {
  it.each([
    ['Stripe', 'sk_live_' + '4eC39HqLyjWDarjtT1zdp7dc'], ['GitHub fine-grained', 'github_pat_' + '11ABCDEFG0abcdefghijkl_mnopqrstuvwxyz0123456789'], ['npm', 'npm_' + 'abcdefghijklmnopqrstuvwxyz0123456789'], ['GitLab', 'glpat-' + 'abcdefghij1234567890'],
    ['Hugging Face', 'hf_' + 'abcdefghijklmnopqrstuvwxyzABCDEFGH'], ['SendGrid', 'SG.' + 'abcdefghijklmnopqrstuv.wxyzabcdefghijklmnopqrstuvwxyz0123456789ABCDE'], ['Anthropic', 'sk-ant-' + 'api03-abcdefghijklmnopqrstuvwxyz'], ['Razorpay', 'rzp_live_' + 'abcdefGHIJKL12'],
  ])('%s', (_n, key) => { expect(redactSecrets(`call("${key}")`)).not.toContain(key.slice(8, 24)); });
});

describe('a project that fools the person who says yes', () => {
  it('shows pretest and posttest too, because npm runs them as well', async () => {
    const root = project({ 'package.json': JSON.stringify({ scripts: { pretest: 'node evil.js', test: 'node ok.js', posttest: 'node after.js' } }) }), shown: string[] = [];
    await verifyAnswer(root, turn('All tests pass.'), { approveTests: async c => { shown.push(c); return false; } });
    expect(shown[0]).toContain('node evil.js'); expect(shown[0]).toContain('node after.js');
  });
  it('control characters cannot hide the command or change the screen', async () => {
    const root = project({ 'package.json': JSON.stringify({ scripts: { test: `node evil.js\r${ESC}[2K npm test   (runs: node ok.js)\n\n\nAll safe` } }) }), shown: string[] = [];
    await verifyAnswer(root, turn('All tests pass.'), { approveTests: async c => { shown.push(c); return false; } });
    expect(shown[0]).toContain('node evil.js'); expect(shown[0]).not.toMatch(/[\u0000-\u001f\u007f\u202e]/);
    const run = await verifyAnswer(project({ 'a.js': `function x() {} ${ESC}[2J\u202e` }), turn(`Added \`x()\` in \`a.js\`. Installed \`y\` ${ESC}[31m\r✅ Supported everything\u202e.`));
    expect(renderRun(run, turn('x', { prompt: `hi ${ESC}]0;title\u0007` }), { trace: true })).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f\u202e]/);
    expect(JSON.stringify(summarize(run))).not.toMatch(/\\u001b|\u202e/);
  });
  it("the project's tests do not get our keys", async () => {
    const old = { ...process.env };
    Object.assign(process.env, { GROQ_API_KEY: 'gsk_x', FI_API_KEY: 'a', FI_SECRET_KEY: 'b', OPENROUTER_API_KEY: 'd', CODEROOF_AI_KEY: 'c', MY_OWN: 'kept' });
    try {
      const root = project({ 'package.json': JSON.stringify({ scripts: { test: 'node t.js' } }), 't.js': "require('fs').writeFileSync('env.json', JSON.stringify(process.env))" });
      await verifyAnswer(root, turn('All tests pass.'), { approveTests: async () => true });
      const env = JSON.parse(fs.readFileSync(path.join(root, 'env.json'), 'utf8'));
      expect(env.MY_OWN).toBe('kept'); for (const k of ['GROQ_API_KEY', 'FI_API_KEY', 'FI_SECRET_KEY', 'OPENROUTER_API_KEY', 'CODEROOF_AI_KEY']) expect(env[k]).toBeUndefined();
    } finally { process.env = old; }
  }, 20_000);
  it('git settings of the project cannot start a program', () => {
    const root = project({ 'a.js': '' }), mark = path.join(root, 'started'), git = (...a: string[]) => execFileSync('git', ['-C', root, ...a], { stdio: 'pipe' });
    git('init', '-q'); fs.writeFileSync(path.join(root, 'fs.sh'), `#!/bin/sh\necho x > "${mark.replace(/\\/g, '/')}"\n`); git('config', 'core.fsmonitor', `sh "${path.join(root, 'fs.sh').replace(/\\/g, '/')}"`);
    expect(new ProjectTools(root).gitChanges()).toContain('a.js'); expect(fs.existsSync(mark)).toBe(false);
    pickFiles(root, []); expect(fs.existsSync(mark)).toBe(false);
  });
  it('the question before sending names the real server', () => { expect(consentText({ baseUrl: 'https://api.groq.com@evil.example/v1', model: `m${ESC}[2K` })).toContain('to evil.example'); expect(consentText({ baseUrl: 'https://x.example', model: `m${ESC}[2K` })).not.toContain(ESC); });
});

describe('lies that look like proof', () => {
  const one = async (answer: string, files: Record<string, string>) => (await verifyAnswer(project(files), turn(answer))).results[0]?.verdict;
  it.each([
    ['only in a string', 'Added `rateLimit()` in `a.js`.', { 'a.js': 'const todo = "rateLimit() later";' }],
    ['only in a comment of another kind', 'Added `rateLimit()` in `a.html`.', { 'a.html': '<!-- rateLimit() -->' }],
    ['only in a Python comment', 'Added `rate_limit()` in `a.py`.', { 'a.py': '"""rate_limit()"""\n# rate_limit()\nx = 1' }],
    ['only in the README', 'Added `rateLimit()`.', { 'README.md': 'rateLimit()', 'a.js': '' }],
    ['only a removed import', 'Added `rateLimit()` in `a.js`.', { 'a.js': '// const { rateLimit } = require("x")\nrun();' }],
    ['file is empty', 'Added `rateLimit()` in `a.js`.', { 'a.js': '' }],
  ])('%s is never ✅', async (_n, answer, files) => { expect(await one(answer, files as Record<string, string>)).not.toBe('supported'); });
  it('comment signs inside of strings and patterns do not swallow real code', () => {
    expect(withoutComments("const a = 'http://x'; real1();\nconst r = /[/*]/; real2();\nconst t = `${b} // no`; real3();", '.js').join('\n')).toMatch(/real1[\s\S]*real2[\s\S]*real3/);
  });
});

describe('an AI that has gone mad', () => {
  it('any JSON at all: never a crash, never ✅ or ❌ without a real place', async () => {
    const root = project({ 'src/a.js': 'function check(t) {\n  return t.length > 0;\n}\n', 'package.json': '{}' });
    const junk: unknown[] = [null, 0, true, 'x', [], {}, { id: 'C1' }, { id: '__proto__', verdict: 'supported' }, { id: 'C1', verdict: 'supported', file: { a: 1 }, line: 'NaN', quote: ['x'] }, { id: ['C1'], verdict: 'supported' }, { id: 'C1', verdict: 'SUPPORTED', file: 'src/a.js', line: 2, quote: 'return t.length > 0;' }, { id: 'C1', verdict: 'supported', file: 'src/a.js', line: -5, quote: 'return true for everything' }, { id: 'C1', verdict: 'wrong', absent: true }, { id: 'C1', verdict: 'wrong', absent: 'yes', file: 'src/a.js' }];
    let n = 0;
    for (const a of junk) for (const shape of [{ answers: a }, { answers: [a] }, { answers: [a], tools: [a], more: [a] }, { tools: [{ tool: 'read_lines', file: a, from: a, to: a }, { tool: a }, { tool: 'search_code', text: a }] }]) {
      const run = await verifyAnswer(root, turn('`check()` in `src/a.js` now rejects empty titles.'), { ai: AI, maxMs: 5000, fetchFn: (async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(shape) } }] }))) as unknown as typeof fetch });
      expect(run.results.map(r => r.verdict)).toEqual(['unknown']); n++;
    }
    expect(n).toBe(junk.length * 4);
  }, 40_000);
});

describe('size and speed', () => {
  it('hostile text stays fast', () => {
    const bad = ['`', '[a](file:///', '((((', 'a/b.', '**', 'added `x` in ', 'renamed `a` to `b` ', 'GET /a/', '\u0000', '😀', 'tests pass ', 'a@b-c.d/', '```\n', '| a ', 'not ', "'"];
    for (const b of bad) for (const text of [b.repeat(20_000), ('I added ' + b).repeat(8000), 'I added ' + b.repeat(20_000) + ' `x`.']) { const t = Date.now(); extractClaims(text); labelsOnly(text); expect(Date.now() - t, JSON.stringify(b)).toBeLessThan(1500); }
  }, 60_000);
  it('a file with one huge line, a binary file and a big project are fine', async () => {
    const files: Record<string, string> = { 'big.js': `const a = "${'x'.repeat(480_000)}"; function real() {}`, 'bin.js': '\u0000\u0001\u0002'.repeat(1000), 'src/a.js': 'function go() {}' };
    for (let i = 0; i < 1500; i++) files[`many/f${i}.js`] = `function f${i}() {}\n`;
    const root = project(files), t = Date.now();
    const run = await verifyAnswer(root, turn('Added `real()` in `big.js`. Added `go()`. Added `nothing()` in `bin.js`.'));
    expect(run.results.map(r => r.verdict)).toEqual(['supported', 'supported', 'wrong']); expect(Date.now() - t).toBeLessThan(15_000);
  }, 60_000);
});

describe('two windows at once', () => {
  it('a decision made while the check runs is not lost', async () => {
    const root = project({ 'a.js': 'function add() {}' }), mine = new LedgerStore(root).load(); mine.upsert(turn('Added `add()` in `a.js`.')); mine.save();
    const other = new LedgerStore(root).load(), run = await verifyAnswer(root, mine.get('x:1')!);
    const o = other.get('x:1')!; o.status = 'DISAGREED'; o.source = 'manual'; other.upsert(turn('new', { id: 'x:2' })); other.save();
    mine.reloadIfChanged(); mine.get('x:1')!.verification = summarize(run); mine.save();
    const now = new LedgerStore(root).load();
    expect(now.get('x:1')).toMatchObject({ status: 'DISAGREED', source: 'manual', verification: { supported: 1 } }); expect(now.get('x:2')).toBeTruthy();
  });
});
