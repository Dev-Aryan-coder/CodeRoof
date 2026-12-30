// 0.12.0: is the AI still at work, what does "agrred" agree to, half-finished code, broken calls, suggestions and the repair message.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import { TurnFile } from '../../src/core/codeStore';
import { Turn } from '../../src/core/types';
import { summarize, verifyAnswer } from '../../src/core/verify';
import { brokenCalls, readApi } from '../../src/core/verify/apiCalls';
import { Changes } from '../../src/core/verify/changes';
import { earlierTalk, mergeFiles, noTask, shortYes, stillWorking, wholeWork } from '../../src/core/verify/context';
import { deepCheck, deepLine, deepMarkdown, getsAround } from '../../src/core/verify/deep';
import { applyChange, realChange, repairPrompt } from '../../src/core/verify/repair';
import { findBrokenCalls, findShortcuts } from '../../src/core/verify/shortcuts';
import { ProjectTools } from '../../src/core/verify/tools';

const dirs: string[] = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
function folder(files: Record<string, string> = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-rep-')); dirs.push(d);
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
  return d;
}
const file = (p: string, before: string | null, after: string): TurnFile => ({ path: p, existed: before !== null, before, after, edits: [], onlyEdits: false });
const turn = (o: Partial<Turn>) => ({ id: 'c:9', sessionId: 'c', stepIndex: 9, prompt: 'x', answer: 'Done!', timestamp: new Date().toISOString(), ...o }) as Turn;

describe('is the AI still at work?', () => {
  const T = '2026-12-30T09:17:48Z';
  const set = (steps: object[], idle: boolean | null, extra: object[] = []) => {
    const d = folder({ '.coderoof/config.json': '{}' }), log = path.join(d, 'transcript_full.jsonl');
    fs.writeFileSync(log, [{ step_index: 9, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: T, content: 'go' }, ...steps].map(s => JSON.stringify(s)).join('\n'));
    if (idle !== null) fs.writeFileSync(path.join(d, '.coderoof/inbox.jsonl'), [{ v: 1, event: 'Stop', conversationId: 'c', transcriptPath: log, fullyIdle: idle, ts: new Date().toISOString() }, ...extra].map(e => JSON.stringify(e)).join('\n') + '\n');
    return stillWorking(d, turn({}), log);
  };
  const text = { step_index: 12, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'Running the tests now.' };
  it('a command runs on, although the AI wrote a text', () => { expect(set([text], false)).toMatchObject({ why: 'command' }); });
  it('finished', () => { expect(set([text], true)).toBeNull(); expect(set([text], null)).toBeNull(); });
  it('another chat does not matter', () => { expect(set([text], true, [{ conversationId: 'other', fullyIdle: false, ts: new Date().toISOString() }])).toBeNull(); });
  it('in the middle of its tools', () => { expect(set([text, { step_index: 13, source: 'MODEL', type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'write_file', args: {} }] }], null)).toMatchObject({ why: 'writing' }); });
  it('the user went on: this answer is finished', () => { expect(set([text, { step_index: 14, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'next' }], false)).toBeNull(); });
  it('no chat log', () => { expect(stillWorking(folder(), turn({}), undefined)).toBeNull(); });
});

describe('what a short message agrees to', () => {
  it.each(['agrred', 'agreed', 'ok do it', 'yes', 'YES!', 'build 1 AND 2', 'both', 'ok 👍', 'haan kar do', 'go ahead, start with 1'.replace(', start with 1', '')])('"%s" is only a yes', p => { expect(shortYes(p)).toBe(true); });
  it.each(['add a dark mode', 'yes but make the button blue', 'fix the login', 'no', 'why?', '', 'ok now also delete the old table'])('"%s" says more', p => { expect(shortYes(p)).toBe(false); });
  const list = turn({ id: 'c:3', stepIndex: 3, prompt: 'what should we add?', answer: '1. Rate limit\n2. Shared lists' });
  it('takes the list from the message before, of the same chat', () => {
    const other = turn({ id: 'z:5', sessionId: 'z', stepIndex: 5, answer: 'other chat' });
    expect(earlierTalk(turn({ prompt: 'agrred' }), [list, other])).toEqual({ wishes: 'offer', text: expect.stringContaining('2. Shared lists') });
    expect(earlierTalk(turn({ prompt: 'agrred' }), [other])).toBeNull();
    expect(earlierTalk(turn({ prompt: 'make it blue' }), [list])).toMatchObject({ wishes: 'message' });
    expect(earlierTalk(turn({ prompt: 'a long message that explains everything. '.repeat(6) }), [list])).toBeNull();
  });
  it('"ok" after "ok" goes one more step back', () => {
    const step = turn({ id: 'c:5', stepIndex: 5, prompt: 'ok', answer: 'Step 1 is ready. Go on?' });
    expect(earlierTalk(turn({ prompt: 'yes' }), [list, step])!.text).toContain('Shared lists');
  });
});

describe('the whole piece of work', () => {
  it.each(['this works', 'YES IT WORKING', 'thanks!', 'ok thanks, looks good', 'it works now 🎉', 'agrred'])('"%s" wants nothing new', p => { expect(noTask(p)).toBe(true); });
  it.each(['this works but the login is slow', 'it does not work', 'now add dark mode', 'the app crashes', 'is this good?? change the color', 'works on my phone, not on the pc'])('"%s" is a task', p => { expect(noTask(p)).toBe(false); });
  const idea = turn({ id: 'c:1', stepIndex: 1, prompt: 'what should we add for the resume?', answer: '1. Rate limit\n2. Shared lists' });
  const built = turn({ id: 'c:3', stepIndex: 3, prompt: 'agrred', answer: 'Running the tests now.', wrote: ['src/a.js'] });
  const last = turn({ prompt: 'this works', answer: 'All tests pass.', wrote: ['test/a.test.js'] });
  it('"this works" after "agreed" after a list', () => {
    const w = wholeWork(last, [idea, built, last]);
    expect([w.turns.map(t => t.id), w.root?.id, w.agreed]).toEqual([['c:3', 'c:9'], 'c:1', true]);
    expect(earlierTalk(last, [idea, built, last])).toEqual({ wishes: 'offer', text: expect.stringMatching(/Shared lists[\s\S]*Running the tests now/) });
  });
  it('"thanks" after a real task: the task is the message before', () => {
    const task = turn({ id: 'c:3', stepIndex: 3, prompt: 'add a dark mode', answer: 'Added.', wrote: ['src/a.css'] }), t = turn({ prompt: 'thanks' });
    expect(wholeWork(t, [idea, task])).toMatchObject({ agreed: false, root: { id: 'c:3' }, turns: [{ id: 'c:3' }, { id: 'c:9' }] });
    expect(earlierTalk(t, [idea, task])).toMatchObject({ wishes: 'before', text: expect.stringContaining('add a dark mode') });
  });
  it('a real task stays alone, and another chat never counts', () => {
    expect(wholeWork(turn({ prompt: 'add a footer' }), [idea, built]).turns).toHaveLength(1);
    expect(wholeWork(last, [{ ...built, sessionId: 'z' } as Turn])).toMatchObject({ root: null, turns: [{ id: 'c:9' }] });
  });
  it('old code from the first answer, new code from the last', () => {
    const m = mergeFiles([[file('a.js', 'one', 'two'), file('b.js', null, 'new')], null, [file('a.js', 'two', 'three')]])!;
    expect(m.map(f => [f.path, f.existed, f.before, f.after])).toEqual([['a.js', true, 'one', 'three'], ['b.js', false, null, 'new']]);
    expect(mergeFiles([null, null])).toBeNull();
  });
});

describe('a way around a protection is always serious', () => {
  it.each(['Login and register rate limits can be bypassed with a fake header', 'Anybody can open the admin page without logging in', 'With a spoofed address the 30-requests limit never blocks them'])('%s', t => { expect(getsAround(t)).toBe(true); });
  it.each(['The rate limiter memory grows forever', 'The login button stays grey', 'Page 2 is empty', 'The user can bypass the intro film'])('not: %s', t => { expect(getsAround(t)).toBe(false); });
});

describe('earlier decisions are shown in the editor too', () => {
  it('kept with the answer, and in the repair message as a question', async () => {
    const d = folder({ 'package.json': '{"dependencies":{"mysql2":"3"}}' }), old = turn({ id: 'c:1', stepIndex: 1, prompt: 'which database?', answer: 'Use **PostgreSQL**.', status: 'AGREED', topic: 'database', timestamp: '2026-01-01T00:00:00Z' });
    const v = summarize(await verifyAnswer(d, turn({ answer: 'I installed `mysql2`.' }), { turns: [old] }));
    expect(v.conflicts).toEqual([expect.stringContaining('You agreed on PostgreSQL (database) earlier. This answer uses MySQL')]);
    expect(repairPrompt({ verification: v })).toContain('Which one is right? Ask me');
  });
});

describe('half-finished code', () => {
  const OLD = '// TODO: an old one\nexport const a = 1;\n';
  const NEW = `${OLD}export function pay() {\n  // TODO: call the bank\n  return true;\n}\ntry { pay(); } catch (e) {\n}\nconst s = "TODO list";\n`;
  it('only what this answer wrote, with the line, and never a text or an old line', () => {
    const d = folder({ 'src/pay.js': NEW }), r = findShortcuts(new ProjectTools(d, new Changes([file('src/pay.js', OLD, NEW)], 0)));
    expect(r.map(x => [x.line, x.what])).toEqual([[4, 'left for later'], [7, 'an error is swallowed, nobody sees it']]);
  });
  it('repaired meanwhile, tests and unknown changes are quiet', () => {
    const d = folder({ 'src/pay.js': 'export function pay() { return bank(); }\n', 'test/pay.test.js': 'const user = {}; // fake user\n' });
    expect(findShortcuts(new ProjectTools(d, new Changes([file('src/pay.js', OLD, NEW), file('test/pay.test.js', null, 'const user = {}; // fake user\n')], 0)))).toEqual([]);
    expect(findShortcuts(new ProjectTools(d))).toEqual([]);
  });
  it('Verify shows it, also when no sentence is about it', async () => {
    const d = folder({ 'src/pay.js': NEW }), run = await verifyAnswer(d, turn({ answer: 'Hello.' }), { files: [file('src/pay.js', OLD, NEW)] });
    expect(run.results).toEqual([]);
    expect(summarize(run).found).toHaveLength(2);
    expect(repairPrompt({ verification: summarize(run) })).toMatch(/1\. src\/pay\.js:4 is not finished: left for later\.\n {3}Code: \/\/ TODO: call the bank/);
  });
});

describe('calls to the own API', () => {
  const API = "const express = require('express');\nconst app = express();\napp.get('/api/users', list);\napp.post('/api/users', add);\napp.delete('/api/users/:id', del);\n";
  const page = (call: string) => `export async function load() {\n  return ${call};\n}\n`;
  const check = (call: string, api = API, more: Record<string, string> = {}) => {
    const code = page(call), d = folder({ 'server/index.js': api, 'web/page.js': code, ...more });
    return findBrokenCalls(new ProjectTools(d, new Changes([file('web/page.js', null, code)], 0)));
  };
  it('an address that is not there, and a wrong method', () => {
    expect(check("fetch('/api/user')")).toMatchObject([{ kind: 'api', file: 'web/page.js', line: 2, what: 'calls GET /api/user, but the project has no such address' }]);
    expect(check("fetch('/api/users', { method: 'PATCH' })")).toMatchObject([{ what: 'calls PATCH /api/users, but there the API only offers GET, POST', note: 'server/index.js:3' }]);
  });
  it.each(["fetch('/api/users')", "fetch(`/api/users/${id}`, { method: 'DELETE' })", "fetch('https://api.github.com/user')", 'fetch(base + path)', "fetch('/api/users?q=1')", "client.post({ security: [{ type: 'http' }], url: '/api/users' })"])('fine or not decided: %s', c => { expect(check(c) ?? []).toEqual([]); });
  it('no own API, or a router written by hand: not checked', () => {
    expect(check("fetch('/api/x')", 'const a = 1;\n')).toBeNull();
    expect(check("fetch('/api/x')", `${API}http.createServer((req) => { if (req.method === 'GET' && pathname === '/api/x') ok(); });\n`)).toBeNull();
  });
  it('an address that this answer took away breaks an old page', () => {
    const code = page("fetch('/api/users')"), now = API.replace(/app\.(get|post)\('\/api\/users',.*\n/g, "app.$1('/api/people', x);\n");
    const d = folder({ 'server/index.js': now, 'web/page.js': code });
    expect(findBrokenCalls(new ProjectTools(d, new Changes([file('server/index.js', API, now)], 0)))).toMatchObject([{ file: 'web/page.js', line: 2 }]);
    // The same mistake was there before: not the work of this answer.
    expect(findBrokenCalls(new ProjectTools(d, new Changes([file('server/index.js', `${now}//\n`, now)], 0)))).toEqual([]);
  });
  it('FastAPI and Spring', () => {
    const api = readApi([{ path: 'b/main.py', text: 'from b.items import router\napp = FastAPI()\napp.include_router(router, prefix="/api")\n' }, { path: 'b/items.py', text: 'router = APIRouter(prefix="/items")\n@router.get("/{id}")\ndef one(id): ...\n' }, { path: 'src/main/java/org/samples/A.java', text: '@RestController\n@RequestMapping("/api/pets")\nclass A {\n  @GetMapping("/{id}")\n  Pet one() {}\n}\n' }, { path: 'web/a.ts', text: "fetch(`/api/items/${id}`);\nfetch('/api/pets/5');\nfetch('/api/pet/5');\n" }]);
    expect(brokenCalls(api).map(b => b.call)).toEqual(['GET /api/pet/5']);
  });
});

describe('suggested code', () => {
  const SRC = 'function a() {\r\n    const ip = req.headers.x;\r\n    return ip;\r\n}\r\n';
  it('fits although the spaces differ, and keeps the ends of the lines', () => {
    const c = realChange(SRC, 'a.js', '  const ip = req.headers.x;', '  const ip = trusted\n    ? req.headers.x : req.ip;')!;
    expect(c).toMatchObject({ line: 2, old: '    const ip = req.headers.x;', new: '    const ip = trusted\n      ? req.headers.x : req.ip;' });
    expect(applyChange(SRC, c)).toBe('function a() {\r\n    const ip = trusted\r\n      ? req.headers.x : req.ip;\r\n    return ip;\r\n}\r\n');
    expect(applyChange('something else', c)).toBeNull();
  });
  it.each([['not there', 'const nope = 1;', 'x'], ['the same', '    return ip;', 'return ip;'], ['a bracket is lost', '    return ip;', 'if (ip) { return ip;'], ['masked', '    return ip;', 'return "[REDACTED]";'], ['no text', '    return ip;', 5]])('thrown away: %s', (_n, old, now) => { expect(realChange(SRC, 'a.js', old, now)).toBeNull(); });
  it('two places: thrown away', () => { expect(realChange('go(now);\ngo(now);\n', 'a.js', 'go(now);', 'stop(now);')).toBeNull(); });
});

describe('deep check with an agreed list', () => {
  const SRC = 'export function limit(req) {\n  const ip = req.headers.x;\n  return check(ip);\n}\n', line = { file: 'src/limit.js', line: 2, quote: 'const ip = req.headers.x;' };
  const run = async (prompt: string, change: unknown) => {
    const d = folder({ 'src/limit.js': SRC }), asked: string[] = [];
    const ai = { requests: 0, last: { model: 'x', tokensIn: 0, tokensOut: 0 }, used: new Set<string>(), model: 'x', async ask(what: string, _s: string, q: string) { this.requests++; asked.push(q); return (what === 'second reader' ? { answers: [{ id: 'P1', is: 'A', ...line }, { id: 'W2', is: 'no' }] } : { wishes: [{ text: 'rate limit', state: 'done', ...line }, { text: 'shared lists', state: 'missing', why: 'no code for it' }], problems: [{ title: 'fake header', when: 'w', then: 't', serious: 'high', steps: [{ ...line, text: 'reads it' }], fix: 'use req.ip', change }] }) as Record<string, unknown>; } };
    const t = turn({ prompt, answer: 'I built it in `src/limit.js`.' });
    const r = await deepCheck(t, new ProjectTools(d, new Changes([file('src/limit.js', null, SRC)], 0)), ai, earlierTalk(t, [turn({ id: 'c:3', stepIndex: 3, prompt: 'ideas?', answer: '1. rate limit\n2. shared lists, mail me at boss@home.com' })]));
    return { r, asked, md: deepMarkdown(r).join('\n') };
  };
  it('compares with the list, but does not order the rest', async () => {
    const { r, asked, md } = await run('agrred', { file: 'src/limit.js', old: '  const ip = req.headers.x;', new: '  const ip = req.ip;' });
    expect(asked[0]).toContain('2. shared lists'); expect(asked[0]).not.toContain('boss@home.com');
    expect(asked[1]).not.toContain('req.ip'); // the second reader stays neutral
    expect(deepLine(r)).toContain('you agreed to 2 things: 1 done, 1 not or only partly');
    expect(md).toContain('You agreed to this list'); expect(md).toMatch(/- {3}const ip = req\.headers\.x;\n {5}\+ {3}const ip = req\.ip;/);
    const p = repairPrompt({ deep: r })!;
    expect(p).toContain('1. fake header.'); expect(p).toContain('src/limit.js:2'); expect(p).not.toContain('shared lists');
  });
  it('a real wish that is missing goes into the message; invented code does not', async () => {
    const { r } = await run('add a rate limit and shared lists please', { file: 'src/limit.js', old: 'const nothing = like(this);', new: 'x' });
    expect(r.problems[0].change).toBeUndefined();
    expect(repairPrompt({ deep: r })).toContain('I asked for this, and it is not there: shared lists.');
  });
  it('nothing found: no message', () => { expect(repairPrompt({})).toBeNull(); });
});
