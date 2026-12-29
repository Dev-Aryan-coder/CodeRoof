// Mass test for false alarms: many true and false sentences about a real, big project. No AI, nothing of the project is started.
//   node evals/mass.mjs <folder of a git project> [--n 120] [--show]
// The truth comes from the project itself with simple means that share no code with the Verifier: `git ls-files` and plain text search.
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fileURLToPath } from 'url';
import * as esbuild from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), args = process.argv.slice(2), dir = path.resolve(args.find(a => !a.startsWith('--')) ?? '.');
const N = Number(args.includes('--n') ? args[args.indexOf('--n') + 1] : 120), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-mass-'));
let seed = 7; // the same sentences in every run
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, pick = l => l[Math.floor(rnd() * l.length)];
const some = (l, n) => { const c = [...l], out = []; while (c.length && out.length < n) out.push(c.splice(Math.floor(rnd() * c.length), 1)[0]); return out; };
try {
  await esbuild.build({ stdin: { contents: "export { verifyAnswer } from './src/core/verify';", resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', outfile: path.join(tmp, 'lib.cjs'), logLevel: 'error' });
  const { verifyAnswer } = createRequire(import.meta.url)(path.join(tmp, 'lib.cjs'));
  const files = execFileSync('git', ['-C', dir, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 5e7 }).split('\0').filter(Boolean);
  const code = files.filter(f => /\.(?:ts|tsx|js|py|java|go|rs|rb|cs|php|kt)$/.test(f) && fs.existsSync(path.join(dir, f)) && fs.statSync(path.join(dir, f)).size < 400_000);
  const names = new Set(), whole = [];
  const defs = [], routes = [];
  for (const f of some(code, 700)) {
    const lines = fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/);
    lines.forEach(l => {
      const d = /^\s*(?:export\s+)?(?:default\s+)?(?:pub(?:\([a-z]+\))?\s+)?(?:public\s+|private\s+|protected\s+|static\s+|async\s+|abstract\s+)*(def|func|fn|class|function|struct|interface|enum|trait)\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w{3,})/.exec(l);
      if (d) { defs.push([f, d[2], d[1]]); names.add(d[2]); }
    });
  }
  const text = (f, n) => fs.readFileSync(path.join(dir, f), 'utf8').includes(n);
  const T = [], F = []; // [sentence, truth]
  for (const f of some(files.filter(f => /\.\w{1,5}$/.test(f) && !/\s/.test(f)), N)) T.push(`Created \`${f}\`.`);
  for (const f of some(files.filter(f => /\.\w{1,5}$/.test(f) && !/\s/.test(f)), N)) T.push(`Created \`${path.basename(f)}\`.`);
  for (const [f, n, k] of some(defs, N)) T.push(/class|struct|interface|enum|trait/.test(k) ? `Added \`${n}\` to \`${f}\`.` : `Added \`${n}()\` to \`${f}\`.`);
  for (const [, n, k] of some(defs, N)) T.push(/class|struct|interface|enum|trait/.test(k) ? `Added the \`${n}\` class.` : `Added a new helper \`${n}()\`.`);
  for (const f of some(code, N)) F.push(`Created \`${path.dirname(f)}/${pick(['invoice', 'zebra', 'billing'])}${pick(['Export', 'Sync', 'Quota'])}${path.extname(f)}\`.`);
  for (const [f] of some(defs, N)) { const [, other] = pick(defs); if (!text(f, other)) F.push(`Added \`${other}()\` to \`${f}\`.`); }
  for (let i = 0; i < N; i++) F.push(`Added a new helper \`${pick(['calc', 'sync', 'load'])}Zebra${pick(['Invoice', 'Quota', 'Ledger'])}${i}()\`.`);
  for (const f of some(code, N)) F.push(`Deleted \`${f}\`.`);
  for (const [f, n] of some(defs, N)) F.push(`Added \`${n}ViaZebra()\` to \`${f}\`.`);
  for (const p of ['zebra-invoice-kit', 'quota-ledger', 'billing-sync-zebra']) F.push(`Added the \`${p}\` dependency to the project.`);

  const kinds = {}, bad = [];
  let slow = 0;
  const t0 = performance.now();
  for (const [list, truth] of [[T, true], [F, false]]) for (let i = 0; i < list.length; i += 25) {
    const part = list.slice(i, i + 25), t = performance.now();
    const run = await verifyAnswer(dir, { id: 'm', answer: part.map(s => `- ${s}`).join('\n'), prompt: '', timestamp: new Date().toISOString() }, {});
    slow = Math.max(slow, performance.now() - t);
    for (const s of part) {
      const r = run.results.filter(r => r.claim.text === s), v = r.some(x => x.verdict === (truth ? 'wrong' : 'supported')) ? 'BAD' : r.some(x => x.verdict === (truth ? 'supported' : 'wrong')) ? 'right' : r.length ? 'cannot check' : 'missed';
      const k = `${truth ? 'true ' : 'false'} ${s.replace(/`[^`]*`/g, '…').slice(0, 34)}`;
      (kinds[k] ??= {})[v] = (kinds[k][v] ?? 0) + 1;
      if (v === 'BAD') bad.push(`${truth ? 'FALSE ALARM' : 'WRONG YES'}  ${s}  →  ${r[0].reason} [${r[0].proof[0]?.file ?? ''} ${r[0].proof[0]?.text ?? ''}]`);
    }
  }
  const sum = v => Object.values(kinds).reduce((a, k) => a + (k[v] ?? 0), 0);
  console.log(`${path.basename(dir)}: ${files.length} files, ${T.length} true and ${F.length} false sentences, ${Math.round((performance.now() - t0) / 1000)} s, slowest check of 25 claims ${Math.round(slow)} ms`);
  console.log(`  right ${sum('right')}, cannot check ${sum('cannot check')}, missed ${sum('missed')}, WRONG VERDICTS ${sum('BAD')}`);
  if (args.includes('--show')) { for (const [k, v] of Object.entries(kinds)) console.log(`  ${k.padEnd(42)} ${JSON.stringify(v)}`); }
  for (const b of bad.slice(0, 14)) console.log('   ' + b.slice(0, 330));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
