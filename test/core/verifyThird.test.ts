// The third reader: what is still open gets one more question. It must never become a guess that looks like a proof.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { TurnFile } from '../../src/core/codeStore';
import { Turn } from '../../src/core/types';

type Reply = Record<string, unknown>;
let first: Reply, neutral: string, third: Reply;
const asked: { what: string; text: string }[] = [];
vi.mock('../../src/core/verify/ownAi', () => ({
  OwnAiClient: class {
    requests = 0; last = { model: 'x', tokensIn: 0, tokensOut: 0 }; used = new Set(['x']); roomy = true; model = 'x';
    async ask(what: string, _s: string, text: string) {
      this.requests++; asked.push({ what, text });
      return what === 'second reader' ? { answers: [{ id: 'C1', is: neutral }] } : { answers: [{ id: 'C1', ...(what === 'third reader' ? third : first) }] };
    }
  },
}));
import { summarize, verifyAnswer } from '../../src/core/verify';
import { kindOf, sumUp } from '../../src/core/verify/label';

const dirs: string[] = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const APP = "const app = express();\napp.post('/todos', (req, res) => {\n  if (!req.body.title) return res.status(400).json({});\n  res.status(201).json({});\n});\n";
const FILES = [{ path: 'src/app.js', existed: true, before: APP.replace(/ {2}if.*\n/, ''), after: APP, edits: [], onlyEdits: false } as unknown as TurnFile];
async function go(answer: string) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-third-')); dirs.push(d); asked.length = 0;
  fs.mkdirSync(path.join(d, 'src')); fs.writeFileSync(path.join(d, 'src/app.js'), APP);
  const run = await verifyAnswer(d, { id: 'x', answer, prompt: '', timestamp: new Date(Date.now() - 1000).toISOString() } as Turn, { files: FILES, earlier: [], ai: { baseUrl: 'https://antigravity.google', model: 'x', cli: '/x' } });
  return { run, r: run.results[0] };
}
const LINE = { file: 'src/app.js', line: 3, quote: 'if (!req.body.title) return res.status(400).json({});' };
const CLAIM = 'A missing title in `src/app.js` now gives status 400.';

describe('the third reader', () => {
  it('decides when nobody said the opposite and the line is real', async () => {
    first = { verdict: 'supported', ...LINE, line: 1, quote: 'not a real line at all' }; neutral = 'true'; third = { verdict: 'supported', ...LINE, why: 'line 3 does it' };
    const { r } = await go(CLAIM);
    expect(r).toMatchObject({ verdict: 'supported', by: 'ai', votes: 'supported/supported/supported', proof: [{ line: 3 }] });
    expect(asked.map(a => a.what)).toEqual(['check claims', 'second reader', 'third reader']);
    expect(asked[1].text).not.toContain('one reader'); // the neutral question stays neutral
    expect(asked[2].text).toContain('one reader: the claim is true');
  });
  it('a single no stops it: only "probably", never a verdict', async () => {
    first = { verdict: 'supported', ...LINE }; neutral = 'false'; third = { verdict: 'supported', ...LINE };
    const { r, run } = await go(CLAIM);
    expect(r).toMatchObject({ verdict: 'unknown', lean: 'supported', votes: 'supported/wrong/supported' });
    expect(kindOf(r)).toBe('maybeTrue');
    expect(run.results.filter(x => x.verdict !== 'unknown')).toHaveLength(0);
    expect(summarize(run)).toMatchObject({ supported: 0, wrong: 0, unknown: 1, results: [{ lean: 'supported' }] });
  });
  it('all agree, but the line is invented: only "probably"', async () => {
    const lie = { verdict: 'supported', file: 'src/app.js', line: 3, quote: 'validateTitle(req.body.title)' };
    first = lie; neutral = 'true'; third = lie;
    expect((await go(CLAIM)).r).toMatchObject({ verdict: 'unknown', lean: 'supported' });
  });
  it('a file that does not exist is proof, when the sentence is about it', async () => {
    first = { verdict: 'wrong', file: 'src/limit.js', absent: true }; neutral = 'false'; third = { verdict: 'wrong', missing_file: 'src/limit.js' };
    const about = await go('`src/limit.js`:\n- Sets the header `X-Limit` for every client');
    const r = about.run.results.find(x => x.claim.text.includes('X-Limit'))!;
    if (r.by === 'ai') expect(r).toMatchObject({ verdict: 'wrong', proof: [{ text: 'this file does not exist' }] }); else expect(r.verdict).toBe('wrong');
  });
  it('"left unchanged" and "no new packages" cannot be wrong only because something is missing', async () => {
    neutral = 'false'; third = { verdict: 'wrong', file: 'src/app.js', absent: true };
    first = { verdict: 'wrong', file: 'src/app.js', absent: true };
    for (const r of (await go('The answer in `src/app.js` is left as it was before.')).run.results) if (r.by === 'ai') expect(r.verdict).toBe('unknown');
    first = { verdict: 'wrong', ...LINE, quote: 'not a real line at all' }; // refused, so the third reader is asked
    for (const r of (await go('The error handling in `src/app.js` needs no new middleware.')).run.results) if (r.by === 'ai') expect(r).toMatchObject({ verdict: 'unknown', lean: 'wrong' });
  });
  it('nobody knows: "please look", without an opinion', async () => {
    first = { verdict: 'unknown' }; neutral = 'unclear'; third = { verdict: 'unknown' };
    const { r } = await go(CLAIM);
    expect(r.lean).toBeUndefined(); expect(kindOf(r)).toBe('open');
  });
});

describe('labels', () => {
  it('speed and safety are for the user to decide', async () => {
    first = { verdict: 'supported', ...LINE }; neutral = 'false'; third = { verdict: 'unknown' };
    const { run } = await go('The API is safe for production now.');
    expect(run.results.map(kindOf)).toEqual(['yours']);
  });
  it('the sum always names wrong and true, the rest only when it is there', () => {
    expect(sumUp([])).toBe('0 wrong, 0 true');
    expect(sumUp([{ verdict: 'unknown', lean: 'wrong' }, { verdict: 'unknown' }, { verdict: 'supported' }])).toBe('0 wrong, 1 probably wrong, 1 to look at, 1 true');
    expect(sumUp([{ verdict: 'wrong' }], ' · ', true)).toBe('❌ 1 wrong · ✅ 0 true');
  });
});

describe('while the own AI is reading', () => {
  it('the page says so, but not for ever', async () => {
    const { stillReading } = await import('../../src/core/verify/label');
    const now = Date.now(), at = (min: number) => new Date(now - min * 60_000).toISOString();
    expect(stillReading({ at: at(1), reading: true }, now)).toBe(true);
    expect(stillReading({ at: at(1) }, now)).toBe(false);
    expect(stillReading({ at: at(30), reading: true }, now)).toBe(false); // the editor was closed in between
  });
  it('two files with the same name: the link says which one, and the AI gets it', async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-links-')); dirs.push(d); asked.length = 0;
    for (const [f, t] of [['src/app.js', 'serverCode();\n'], ['public/app.js', `${'// a line\nlet a = 1;\n'.repeat(390)}browserCode();\n`]]) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
    first = { verdict: 'unknown' }; neutral = 'unclear'; third = { verdict: 'unknown' };
    const url = `file:///${d.replace(/\\/g, '/').replace(/^\//, '')}/public/app.js`;
    const run = await verifyAnswer(d, { id: 'x', answer: `- **Frontend:** [app.js](${url}) handles the \`fetch\` calls to the backend.`, prompt: '', timestamp: new Date().toISOString() } as Turn, { ai: { baseUrl: 'https://antigravity.google', model: 'x', cli: '/x' } });
    expect(run.results[0].claim.links).toEqual(['public/app.js']);
    expect(asked[0].text).toContain('browserCode();'); // line 781 of a long file
    expect(asked[0].text).not.toContain(path.basename(d)); // the folder on this computer is not sent
  });
});
