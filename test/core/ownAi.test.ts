import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PassThrough } from 'stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Turn } from '../../src/core/types';
import { verifyAnswer } from '../../src/core/verify';
import { AiSent } from '../../src/core/verify/ai';
import { allowSend, consentText, maySend } from '../../src/core/verify/consent';
import { countOwnAi, findAgy, ownAi, OwnAiClient } from '../../src/core/verify/ownAi';

let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-own-')); fs.mkdirSync(path.join(root, '.coderoof')); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

interface Call { cmd: string; args: string[]; opts: { cwd: string; shell: boolean; env: Record<string, string> }; asked: string }
/** A stand-in for `agy`: gets the question, gives one result line. */
function fake(reply: (text: string, n: number) => { result?: object; err?: string; hang?: boolean }) {
  const calls: Call[] = [];
  let killed = 0;
  const start = ((cmd: string, args: string[], opts: Call['opts']) => {
    const p = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => { killed++; p.emit('close', null); return true; } });
    let got = '';
    p.stdin.on('data', d => { got += String(d); });
    p.stdin.on('end', () => {
      const asked = JSON.parse(got).message.content as string;
      calls.push({ cmd, args, opts, asked });
      const r = reply(asked, calls.length);
      if (r.hang) return;
      if (r.err) p.stderr.write(r.err);
      if (r.result) p.stdout.write(`{"event":"init"}\n${JSON.stringify({ event: 'result', result: r.result })}\n`);
      setTimeout(() => p.emit('close', 0), 5);
    });
    return p;
  }) as unknown as ConstructorParameters<typeof OwnAiClient>[3];
  return { calls, start, killed: () => killed };
}
const ok = (o: object | string) => ({ result: { status: 'SUCCESS', response: typeof o === 'string' ? o : JSON.stringify(o), usage: { input_tokens: 10, output_tokens: 5 } } });
const cfg = { baseUrl: 'https://antigravity.google', model: 'x', cli: path.resolve('/x/agy') };

describe('the own Antigravity as reader', () => {
  it('runs in an empty folder, without a shell, never skips permissions, and does not get our keys', async () => {
    process.env.CODEROOF_TEST_ONLY = 'a';
    const f = fake(() => ok({ a: 1 })), sent: AiSent[] = [], c = new OwnAiClient(cfg, Date.now() + 60_000, s => sent.push(s), f.start);
    const mail = ['me', 'home.com'].join('@');
    expect(await c.ask('check', 'SYSTEM', `write to ${mail}`)).toEqual({ a: 1 });
    delete process.env.CODEROOF_TEST_ONLY;
    const [call] = f.calls;
    expect(call.opts.shell).toBe(false);
    expect(fs.readdirSync(call.opts.cwd)).toEqual([]);
    expect(call.args.join(' ')).toContain('--mode plan');
    expect(call.args.join(' ')).not.toMatch(/skip-permissions|accept-edits/);
    expect(call.args.join(' ')).not.toContain('SYSTEM'); // the text goes through standard input
    expect(call.opts.env.CODEROOF_TEST_ONLY).toBeUndefined();
    expect(call.asked).not.toContain(mail);
    expect(sent[0].text).toBe(call.asked); // what is logged is what was sent
    expect(sent[0].host).toBe('antigravity.google');
    expect(c.last.tokensIn).toBe(10);
  });
  it('asks once more after a reply without JSON, then gives up', async () => {
    const f = fake((_t, n) => (n === 1 ? ok('hello') : ok('here: {"b":2}')));
    expect(await new OwnAiClient(cfg, Date.now() + 60_000, undefined, f.start).ask('x', 's', 'u')).toEqual({ b: 2 });
    await expect(new OwnAiClient(cfg, Date.now() + 60_000, undefined, fake(() => ok('no')).start).ask('x', 's', 'u')).rejects.toThrow('no usable answer');
  });
  it('says plainly what is wrong: limit, sign-in, time', async () => {
    const say = (r: Parameters<typeof fake>[0], ms = 60_000) => new OwnAiClient(cfg, Date.now() + ms, undefined, fake(r).start).ask('x', 's', 'u');
    await expect(say(() => ({ result: { status: 'ERROR', error: 'RESOURCE_EXHAUSTED: quota' } }))).rejects.toThrow('limit of your Antigravity');
    await expect(say(() => ({ result: { status: 'ERROR', error: 'Individual quota reached. Resets in 1h38m43s.' } }))).rejects.toThrow('It comes back in 1h 38m.');
    await expect(say(() => ({ err: 'Please login first' }))).rejects.toThrow('not signed in');
    await expect(say(() => ({ result: { status: 'ERROR', error: 'strange' } }))).rejects.toThrow('gave no answer');
    const slow = fake(() => ({ hang: true }));
    await expect(new OwnAiClient(cfg, Date.now() + 5100, undefined, slow.start).ask('x', 's', 'u')).rejects.toThrow('in time');
    expect(slow.killed()).toBe(1);
  }, 10_000);
  it('is found only as a real program in a full path', () => {
    const name = process.platform === 'win32' ? 'agy.exe' : 'agy', dir = path.resolve('/tools');
    expect(findAgy({ PATH: ['.', 'bin', dir].join(path.delimiter), LOCALAPPDATA: dir }, p => !p.startsWith(os.homedir()))).toBe(path.join(dir, name));
    expect(findAgy({ PATH: '' }, () => false)).toBeNull();
    expect(ownAi(null)).toBeNull();
  });
  it('needs its own yes, and stops counting at a new day', () => {
    expect(maySend(root, cfg)).toBe(false);
    allowSend(root, cfg);
    expect(maySend(root, cfg)).toBe(true);
    expect(consentText(cfg)).toContain('cannot change your project');
    countOwnAi(root, true); countOwnAi(root, true);
    expect(countOwnAi(root)).toBe(2);
    expect(countOwnAi(root, false, new Date(Date.now() + 86_400_000))).toBe(0);
  });
  it('keeps what an earlier check decided', async () => {
    fs.writeFileSync(path.join(root, 'a.js'), 'function add(a, b) { return a + b; }\n');
    const turn = { id: 't', answer: '- Added `add` to `a.js`\n- `add` in `a.js` rounds the result to two digits', timestamp: new Date().toISOString() } as Turn;
    const first = await verifyAnswer(root, turn);
    const known = first.results.map(r => ({ ...r, verdict: 'supported' as const, reason: 'decided before' }));
    const again = await verifyAnswer(root, turn, { before: known });
    expect(again.results.map(r => r.reason)).toEqual(known.map(() => 'decided before'));
  });
});
