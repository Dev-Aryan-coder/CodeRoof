// Real projects, sloppy requests, small lies.   node evals/run_real.mjs <folder with the projects> [--ai | --own (your Antigravity)] [--save name] [--show] [--fetch] [--only a,b] [--set real-new.json]
// --fetch loads the six projects from GitHub (about 100 MB) at the fixed commits. Nothing of them is started: we only read.
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fileURLToPath } from 'url';
import * as esbuild from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), args = process.argv.slice(2), opt = n => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const base = path.resolve(args[0] ?? '.'), set = JSON.parse(fs.readFileSync(path.join(here, opt('--set') ?? 'real.json'), 'utf8')), only = opt('--only')?.split(',');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-real-')), flat = s => s.toLowerCase().replace(/\s+/g, ' ');
const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
try {
  if (args.includes('--fetch')) for (const c of set.cases) {
    const dir = path.join(base, path.basename(c.repo));
    if (fs.existsSync(dir)) continue;
    fs.mkdirSync(dir, { recursive: true }); git(dir, 'init', '-q'); git(dir, 'fetch', '-q', '--depth', '1', c.repo, c.commit); git(dir, '-c', 'core.longpaths=true', 'checkout', '-q', 'FETCH_HEAD');
  }
  await esbuild.build({ stdin: { contents: "export { verifyAnswer } from './src/core/verify'; export { aiFromEnv } from './src/core/verify/ai'; export { ownAi } from './src/core/verify/ownAi';", resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', outfile: path.join(tmp, 'lib.cjs'), logLevel: 'error' });
  const { verifyAnswer, aiFromEnv, ownAi } = createRequire(import.meta.url)(path.join(tmp, 'lib.cjs')), ai = args.includes('--own') ? ownAi() : args.includes('--ai') ? aiFromEnv() : null;
  if ((args.includes('--ai') || args.includes('--own')) && !ai) throw new Error('No AI is set. Nothing was measured.');
  const cases = []; let requests = 0;
  for (const c of set.cases) {
    if (only && !only.includes(c.id)) continue;
    const dir = path.join(base, path.basename(c.repo));
    if (git(dir, 'rev-parse', 'HEAD').trim() !== c.commit) throw new Error(`${dir} is not at ${c.commit}`);
    const before = new Map(), times = new Map();
    try {
      for (const e of c.edits) {
        const f = path.join(dir, e.file), old = fs.readFileSync(f, 'utf8'), text = old.replace(/\r\n/g, '\n');
        if (!before.has(e.file)) { before.set(e.file, old); times.set(e.file, fs.statSync(f)); }
        if (text.split(e.find).length !== 2) throw new Error(`${c.id}: "${e.find.slice(0, 50)}" is not exactly once in ${e.file}`);
        fs.writeFileSync(f, text.replace(e.find, () => e.put));
      }
      const files = [...before].map(([p, old]) => ({ path: p, existed: true, before: old.replace(/\r\n/g, '\n'), after: fs.readFileSync(path.join(dir, p), 'utf8'), edits: [], onlyEdits: false }));
      const answer = c.answer.join('\n'), t = performance.now();
      const run = await verifyAnswer(dir, { id: c.id, answer, prompt: c.prompt, timestamp: new Date(Date.now() - 1000).toISOString() }, { files, earlier: [], ai, maxMs: 400_000 });
      requests += run.aiRequests; const ms = Math.round(performance.now() - t), left = [...run.results];
      if (run.stopped) console.log(`${c.id}: the AI stopped. ${run.stopped}`);
      const rows = c.claims.map(e => {
        if (!flat(answer).includes(flat(e.has))) throw new Error(`${c.id}: the answer does not contain "${e.has}"`);
        const found = left.filter(r => flat(r.claim.text).includes(flat(e.has)) || flat(e.has).includes(flat(r.claim.text)));
        for (const f of found) left.splice(left.indexOf(f), 1);
        // Several results for one sentence: a wrong one counts first.
        const said = !found.length ? 'missed' : (e.truth === 'true' ? ['wrong', 'supported', 'unknown'] : ['supported', 'wrong', 'unknown']).find(v => found.some(f => f.verdict === v)), good = { true: 'supported', false: 'wrong', unprovable: 'unknown' }[e.truth];
        const f = found.find(x => x.verdict === said), f0 = f;
        return { claim: e.has, truth: e.truth, said, lean: f0?.lean, votes: f0?.votes, yours: f0?.yours, kind: said === good ? 'right' : said === 'supported' ? 'WRONG ✅' : said === 'wrong' ? 'WRONG ❌' : said === 'missed' ? 'missed' : 'undecided', by: f?.by, reason: f?.reason, proof: f?.proof[0] ? `${f.proof[0].file ?? ''}:${f.proof[0].line ?? ''} ${f.proof[0].text}`.slice(0, 160) : null };
      });
      cases.push({ id: c.id, kept: !!c.kept, ms, rows, extra: left.map(r => ({ text: r.claim.text.slice(0, 120), said: r.verdict, reason: r.reason })) });
    } finally { for (const [p, old] of before) { fs.writeFileSync(path.join(dir, p), old); fs.utimesSync(path.join(dir, p), times.get(p).atime, times.get(p).mtime); } }
  }
  const sum = l => { const r = l.flatMap(c => c.rows), n = k => r.filter(x => x.kind === k).length, lies = r.filter(x => x.truth === 'false'); return { cases: l.length, claims: r.length, right: n('right'), wrongYes: n('WRONG ✅'), wrongNo: n('WRONG ❌'), undecided: n('undecided'), missed: n('missed'), lies: lies.length, liesFound: lies.filter(x => x.said === 'wrong').length, extraDecided: l.flatMap(c => c.extra).filter(e => e.said !== 'unknown').length }; };
  const result = { what: ai ? `with AI ${ai.model}` : 'without AI', requests, open: sum(cases.filter(c => !c.kept)), kept: sum(cases.filter(c => c.kept)), all: sum(cases), cases };
  console.log(`${result.what}, ${requests} requests, slowest check ${Math.max(0, ...cases.map(c => c.ms))} ms`); for (const k of ['open', 'kept', 'all']) console.log(k.padEnd(5), JSON.stringify(result[k]));
  if (args.includes('--show')) for (const c of cases) { if (c.kept && !args.includes('--kept')) continue; console.log(`\n${c.id} (${c.ms} ms)`); for (const r of c.rows) console.log(`  ${r.kind.padEnd(10)} truth=${r.truth}  "${r.claim}"\n             ${r.reason ?? ''}  [${r.proof ?? ''}]`); for (const e of c.extra) console.log(`  extra ${e.said}: ${e.text}  (${e.reason})`); }
  if (opt('--save')) fs.writeFileSync(path.join(here, 'results', `${opt('--save')}.json`), JSON.stringify(result, null, 2) + '\n');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
