// Autopilot decides without AI when something is checked, whether it is worth it, and when it is silent.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import { AUTO, AutoState, Chat, learn, plan, readAuto, riskOf, silent, writeAuto } from '../../src/core/autopilot';
import { TurnFile } from '../../src/core/codeStore';
import { Turn } from '../../src/core/types';
import { newQuestion, pieceTalk } from '../../src/core/verify/context';

const dirs: string[] = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const folder = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-auto-')); dirs.push(d); fs.mkdirSync(path.join(d, '.coderoof')); return d; };
const file = (p: string, before: string | null, after: string): TurnFile => ({ path: p, existed: before !== null, before, after, edits: [], onlyEdits: false });
const NOW = Date.parse('2026-12-31T12:00:00Z'), min = 60_000;
const turn = (step: number, agoMin: number, o: Partial<Turn> = {}) => ({ id: `c:${step}`, sessionId: 'c', stepIndex: step, prompt: `task ${step}`, answer: 'Done', timestamp: new Date(NOW - agoMin * min).toISOString(), wrote: ['src/a.js'], ...o }) as Turn;
const state = (o: Partial<AutoState> = {}): AutoState => ({ since: new Date(NOW - 100 * min).toISOString(), marks: {}, day: '2026-12-31', deep: 0, tired: {}, ...o });
const chat = (quietMin: number, busy: Chat['busy'] = null) => () => ({ active: NOW - quietMin * min, busy });

describe('is a deep check worth it?', () => {
  const login = "app.post('/login', async (req, res) => {\n  const user = await find(req.body.email);\n  if (!check(req.body.password, user.passwordHash)) return res.status(401).end();\n  res.cookie('session', makeToken(user));\n});\n";
  it('login, money and stored data are', () => {
    expect(riskOf([file('src/server.js', '', login)])).toMatchObject({ why: expect.arrayContaining(['login and access']) });
    expect(riskOf([file('src/pay.py', null, 'def refund(order):\n    stripe.Refund.create(charge=order.charge)\n')]).score).toBeGreaterThanOrEqual(AUTO.riskFrom);
    expect(riskOf([file('db/2.sql', null, 'ALTER TABLE users ADD COLUMN age int;\nUPDATE users SET age = 0;\n')]).score).toBeGreaterThanOrEqual(AUTO.riskFrom);
    expect(riskOf([file('src/list.js', '', Array.from({ length: 260 }, (_, i) => `row(${i});`).join('\n'))]).why).toEqual(['260 new lines in 1 file']);
  });
  it.each([
    ['a colour', [file('src/app.css', 'a{}', 'a{color:red}\n.login{color:blue}\n.password{}\n')]],
    ['a text in the README', [file('README.md', '', login)]],
    ['only tests', [file('test/login.test.js', null, login)]],
    ['a button text', [file('src/Page.jsx', '<b>Send</b>\n', '<b>Send now</b>\n')]],
    ['one word in one line', [file('src/Page.jsx', '', 'const label = "Your session";\n')]],
    ['old risky code beside a small change', [file('src/server.js', `${login}log(1);\n`, `${login}log(2);\n`)]],
    ['nothing', []],
  ])('%s is not', (_n, f) => { expect(riskOf(f as TurnFile[]).score).toBeLessThan(AUTO.riskFrom); });
});

describe('when?', () => {
  it('quick check when the AI is finished, deep check only after a quiet time', () => {
    const t = turn(1, 2);
    expect(plan(state(), [t], chat(0.05), NOW)).toEqual({ quick: [], pieces: [] });
    expect(plan(state(), [t], chat(1), NOW)).toEqual({ quick: [t], pieces: [] });
    expect(plan(state(), [t], chat(4), NOW).pieces).toEqual([{ chat: 'c', turns: [t] }]);
  });
  it('five quick prompts are one piece of work, and only the newest is compared with the files', () => {
    const all = [1, 2, 3, 4, 5].map(i => turn(i, 12 - i)), p = plan(state(), all, chat(5), NOW);
    expect(p.pieces).toEqual([{ chat: 'c', turns: all }]); expect(p.quick).toEqual([all[4]]);
  });
  it('somebody who never stops prompting gets a check too', () => { expect(plan(state(), [turn(1, 30), turn(2, 1)], chat(0.5), NOW).pieces).toHaveLength(1); });
  it('never while the AI works, except when a command hangs or a server runs', () => {
    expect(plan(state(), [turn(1, 20)], chat(10, { since: NOW - 10 * min }), NOW)).toEqual({ quick: [], pieces: [] });
    expect(plan(state(), [turn(1, 20)], chat(10, { since: null }), NOW).pieces).toHaveLength(0);
    expect(plan(state(), [turn(1, 20)], chat(16, { since: NOW - 16 * min }), NOW).pieces).toHaveLength(1);
  });
  it('nothing twice, nothing old, nothing without files', () => {
    expect(plan(state({ marks: { c: 1 } }), [turn(1, 20)], chat(10), NOW).pieces).toEqual([]);
    expect(plan(state({ marks: { c: 1 } }), [turn(1, 20), turn(3, 10)], chat(5), NOW).pieces[0].turns.map(t => t.stepIndex)).toEqual([3]);
    expect(plan(state({ since: new Date(NOW - 5 * min).toISOString() }), [turn(1, 20)], chat(10), NOW)).toEqual({ quick: [], pieces: [] });
    expect(plan(state({ since: '2020-01-01T00:00:00Z' }), [turn(1, 7 * 60)], chat(400), NOW)).toEqual({ quick: [], pieces: [] });
    expect(plan(state(), [turn(1, 20, { wrote: [] }), turn(2, 19, { kind: 'codereview' })], chat(10), NOW)).toEqual({ quick: [], pieces: [] });
    expect(plan(state(), [turn(1, 20, { verification: { at: '', mode: 'offline', supported: 1, wrong: 0, unknown: 0, results: [] } })], chat(10), NOW).quick).toEqual([]);
  });
});

describe('it learns when to be silent', () => {
  it('three times "not useful" is enough, a click makes it wake up again', () => {
    const s = state();
    learn(s, 'unfinished', 'not useful'); learn(s, 'unfinished', 'not useful'); expect(silent(s, 'unfinished')).toBe(false);
    learn(s, 'unfinished', 'not useful'); expect(silent(s, 'unfinished')).toBe(true); expect(silent(s, 'lie')).toBe(false);
    learn(s, 'unfinished', 'used'); expect(silent(s, 'unfinished')).toBe(false);
  });
  it('a serious problem that was only closed is told again next time', () => {
    const s = state();
    for (let i = 0; i < 9; i++) { learn(s, 'deep', 'closed'); learn(s, 'lie', 'closed'); }
    expect([silent(s, 'deep'), silent(s, 'lie')]).toEqual([false, true]);
  });
  it('is kept in the project, a new day starts at 0, and a broken file breaks nothing', () => {
    const d = folder();
    writeAuto(d, state({ deep: 4, marks: { c: 7 }, tired: { lie: 2 }, last: 'x' }));
    expect(readAuto(d, NOW)).toMatchObject({ deep: 4, marks: { c: 7 }, tired: { lie: 2 }, last: 'x' });
    expect(readAuto(d, NOW + 24 * 60 * min).deep).toBe(0);
    for (const bad of ['', '[]', '{"marks":5,"tired":"x","since":"never"}', '{']) { fs.writeFileSync(path.join(d, '.coderoof/autopilot.json'), bad); expect(readAuto(d, NOW)).toMatchObject({ marks: {}, tired: {}, deep: 0, since: new Date(NOW).toISOString() }); }
  });
});

describe('several messages, one piece of work', () => {
  it('all requests count, also what an "ok" at the start agreed to', () => {
    const list = turn(1, 40, { prompt: 'ideas?', answer: '1. login 2. tags', wrote: [] }), a = turn(2, 30, { prompt: 'agreed' }), b = turn(3, 20, { prompt: 'make it blue' }), c = turn(4, 10, { prompt: 'add a footer' });
    expect(pieceTalk([a, b, c], [list, a, b, c])).toEqual({ wishes: 'several', text: expect.stringMatching(/2\. tags[\s\S]*agreed[\s\S]*make it blue/) });
    expect(pieceTalk([a, b, c], [list, a, b, c])!.text).not.toContain('add a footer'); // that is the message itself
    expect(pieceTalk([c], [c])).toBeNull();
    expect(pieceTalk([b, turn(5, 5, { prompt: 'thanks' })], [b])).toBeNull();
  });
});

describe('a new question that is not answered yet', () => {
  const T = '2026-12-31T11:59:00Z';
  const set = (idle?: boolean) => {
    const d = folder(), log = path.join(d, 'transcript_full.jsonl');
    fs.writeFileSync(log, [{ step_index: 1, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'a' }, { step_index: 5, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'b', created_at: T }].map(x => JSON.stringify(x)).join('\n'));
    if (idle !== undefined) fs.writeFileSync(path.join(d, '.coderoof/inbox.jsonl'), `${JSON.stringify({ conversationId: 'c', fullyIdle: idle, ts: '2026-12-31T11:59:30Z' })}\n`);
    return { d, log };
  };
  it('the AI works on it', () => { const { d, log } = set(); expect(newQuestion(d, 'c', 1, log)).toMatchObject({ why: 'writing' }); expect(newQuestion(d, 'c', 5, log)).toBeNull(); });
  it('it ended, but is not recorded', () => { const { d, log } = set(true); expect(newQuestion(d, 'c', 1, log)).toBeNull(); });
  it('its command still runs', () => { const { d, log } = set(false); expect(newQuestion(d, 'c', 1, log)).toMatchObject({ why: 'writing' }); });
});
