import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { cloudExplainTurn } from '../../src/core/codebase/cloudExplain';
import { CODEROOF_AI } from '../../src/core/cloud/switch';
import { buildMap } from '../../src/core/codebase/map';
import { cleanText, explainWithOwnAi, fileText, KEY_LIMITS, OWN_LIMITS, planQuestions } from '../../src/core/codebase/ownExplain';
import { IndexedFile, scanProject } from '../../src/core/codebase/scan';
import { absorbSummaries, pendingFiles } from '../../src/core/codebase/summaries';
import { AiError, Asker } from '../../src/core/verify/ai';

let root = '';
afterEach(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); root = ''; });
const GOOD = '**In one sentence:** this file keeps the prices of the shop and gives them to the cart.\n\n#### L1–3 · price\n\n**In short:** looks up a price.';

async function shop() {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-oe-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/price.js'), "export function price(id) {\n  return { tea: 3 }[id];\n}\n");
  fs.writeFileSync(path.join(root, 'src/cart.js'), "import { price } from './price.js';\nconst password = 'Hunter2secret!';\nexport function total(ids) {\n  return ids.reduce((s, i) => s + price(i), 0);\n}\n");
  const index = await scanProject(root), map = buildMap(root, index);
  return { index, map, pending: pendingFiles(index, absorbSummaries(root, [], index), [], map) };
}
const asker = (fn: (text: string, n: number) => Record<string, unknown>, seen: string[] = []) => {
  let n = 0;
  return (): Asker => ({ requests: 0, last: { model: '', tokensIn: 0, tokensOut: 0 }, used: new Set(), model: 'x', ask: async (_w, _s, text) => { seen.push(text); return fn(text, n++); } });
};

describe('explaining files with the own AI', () => {
  it('CodeRoof AI is switched off', () => expect(CODEROOF_AI).toBe(false));

  it('sends blocks with line numbers and masks secrets; the result is stored and not asked again', async () => {
    const { index, map, pending } = await shop(), seen: string[] = [], got: string[] = [];
    const questions = planQuestions(pending, OWN_LIMITS);
    expect(questions).toHaveLength(1);
    const run = await explainWithOwnAi(questions, { root, project: 'shop', map, limits: OWN_LIMITS, onDone: b => got.push(...b.map(x => x.path)),
      asker: asker(() => ({ files: [{ path: './src/price.js', text: GOOD }, { path: 'src\\cart.js', text: GOOD }, { path: '../evil.js', text: GOOD }] }), seen) });
    expect(seen[0]).toContain('#### L1');
    expect(seen[0]).toContain('Used by: src/cart.js');
    expect(seen[0]).not.toContain('Hunter2');
    expect(got.sort()).toEqual(['src/cart.js', 'src/price.js']);
    expect(run).toMatchObject({ failed: [], stopped: null });
    const t = cloudExplainTurn(run.done, new Date(Date.now() + 1000), 'your Antigravity AI');
    expect(t).toMatchObject({ model: 'your Antigravity AI', status: 'OPEN', source: 'rules' });
    expect(JSON.stringify(t)).not.toMatch(/CodeRoof AI|credit/);
    expect(pendingFiles(index, absorbSummaries(root, [t], index), [t], map)).toEqual([]);
  });

  it('a useless reply is a failed file, never an explanation', async () => {
    const { map, pending } = await shop();
    const run = await explainWithOwnAi(planQuestions(pending, KEY_LIMITS), { root, project: 'shop', map, limits: KEY_LIMITS, onDone: () => {}, asker: asker((_t, n) => (n ? { files: [{ path: 'x', text: 5 }] } : { text: GOOD })) });
    expect(run.done).toHaveLength(1);
    expect(run.failed).toHaveLength(1);
  });

  it('waits once for a free limit, keeps what is finished and says why it stopped', async () => {
    const { map, pending } = await shop();
    let waits = 0;
    const base = { root, project: 'shop', map, limits: KEY_LIMITS, onDone: () => {}, pause: async () => { waits++; return true; } }, q = planQuestions(pending, KEY_LIMITS);
    const again = await explainWithOwnAi(q, { ...base, asker: asker((_t, n) => { if (n === 1) throw new AiError('The limit of the AI is used up for now.'); return { text: GOOD }; }) });
    expect([again.done.length, again.stopped, waits]).toEqual([2, null, 1]);
    const over = await explainWithOwnAi(q, { ...base, asker: asker((_t, n) => { if (n) throw new AiError('The limit of the AI is used up for now.'); return { text: GOOD }; }) });
    expect(over.done).toHaveLength(1);
    expect(over.stopped).toMatch(/limit/);
    let calls = 0;
    const stop = await explainWithOwnAi(q, { ...base, cancelled: () => calls > 0, asker: asker(() => { calls++; return { text: GOOD }; }) });
    expect([stop.done.length, stop.stopped]).toEqual([1, 'You stopped it.']);
  });

  it('a long file is explained as far as it fits, and says so', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-oe-'));
    fs.writeFileSync(path.join(root, 'big.js'), Array.from({ length: 80 }, (_, i) => `export function f${i}(a) {\n  const b = a + ${i};\n  return b * 2;\n}\n`).join('\n'));
    const index = await scanProject(root), map = buildMap(root, index), f = index.files[0], t = fileText(root, f, map, KEY_LIMITS)!;
    expect(t.to).toBeLessThan(t.total);
    expect(t.text.length).toBeLessThan(KEY_LIMITS.chars + 3000);
    const run = await explainWithOwnAi([[f]], { root, project: 'p', map, limits: KEY_LIMITS, onDone: () => {}, asker: asker(() => ({ text: GOOD })) });
    expect(run.done[0].text).toContain(`lines ${t.to + 1} to ${t.total}`);
  });

  it('never plans more questions than allowed, and headings cannot break the storage', () => {
    const files = Array.from({ length: 60 }, (_, i) => ({ path: `f${i}.js`, lines: 300 }) as IndexedFile);
    expect(planQuestions(files, OWN_LIMITS)).toHaveLength(OWN_LIMITS.questions);
    expect(cleanText(`### src/x.js\n${GOOD}\n## L5 · more`)).toMatch(/^\*\*src\/x\.js\*\*[\s\S]*#### L5 · more$/);
    expect(cleanText('Sorry, I cannot do that.')).toBeNull();
  });
});
