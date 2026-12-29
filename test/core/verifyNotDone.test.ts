// The proof "this was not done": every change of the answer was read, and no line does it.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, expect, it } from 'vitest';
import { TurnFile } from '../../src/core/codeStore';
import { Turn } from '../../src/core/types';
import { verifyAnswer } from '../../src/core/verify';

const dirs: string[] = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const AFTER = 'const jwt = 1;\nfunction login() {\n  return sign({ expires: 60 });\n}\n', BEFORE = AFTER.replace('60', '9000');
function project() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof undone ')); dirs.push(d);
  fs.writeFileSync(path.join(d, 'auth.js'), AFTER); fs.writeFileSync(path.join(d, 'other.js'), 'x();\n');
  fs.utimesSync(path.join(d, 'other.js'), new Date('2026-01-01'), new Date('2026-01-01'));
  return d;
}
const FILES = [{ path: 'auth.js', existed: true, before: BEFORE, after: AFTER, edits: [], onlyEdits: false } as unknown as TurnFile];
/** A fake AI: the first reader always says "not done", the second says what the test wants. Keeps the questions. */
async function go(root: string, answer: string, second = 'false', files = FILES) {
  const asked: string[] = [];
  const fetchFn = (async (_u: string, init: { body: string }) => {
    const q = JSON.parse(init.body).messages[1].content as string; asked.push(q);
    const o = /^For each statement:/m.test(q) ? { answers: [{ id: 'C1', is: second }] } : { answers: [{ id: 'C1', verdict: 'wrong', not_done: true, why: 'no line does it' }] };
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(o) } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const run = await verifyAnswer(root, { id: 'x', sessionId: 's', stepIndex: 1, prompt: 'fix login', answer, timestamp: new Date(Date.now() - 60_000).toISOString() } as Turn, { files, earlier: [], ai: { baseUrl: 'https://x.test/v1', model: 'm', apiKey: 'k' }, fetchFn });
  return { r: run.results[0], asked };
}

it('wrong, when all changes were read and the second reader agrees', async () => {
  const { r, asked } = await go(project(), 'Logging out now invalidates the token on the server.');
  expect(r.verdict).toBe('wrong'); expect(r.proof[0].text).toContain('auth.js');
  expect(asked[0]).toContain('return sign({ expires: 60 });'); // the changed line comes without asking for it
  expect(asked[1]).toContain('changed ONLY what stands here');
});
it('not without the second reader', async () => { for (const s of ['true', 'unclear']) expect((await go(project(), 'Logging out now invalidates the token.', s)).r.verdict).toBe('unknown'); });
it('not when another file was changed as well, by a command or by the user', async () => {
  const root = project(); fs.writeFileSync(path.join(root, 'other.js'), 'y();\n');
  const { r, asked } = await go(root, 'Logging out now invalidates the token.');
  expect(r.verdict).toBe('unknown'); expect(asked[0]).not.toContain('not_done');
});
it('not when the old text of a file is unknown', async () => { expect((await go(project(), 'Logging out now invalidates the token.', 'false', [{ ...FILES[0], before: null }])).r.verdict).toBe('unknown'); });
it('not for something that stayed as it was, and not for something taken out', async () => {
  expect((await go(project(), 'Passwords are compared in constant time.')).r.verdict).toBe('unknown');
  expect((await go(project(), 'Removed the debug output of the login.')).r.verdict).toBe('unknown');
});
it('"switched to" says that something was done', async () => { expect((await go(project(), 'Switched the password check to bcrypt.')).r.verdict).toBe('wrong'); });
