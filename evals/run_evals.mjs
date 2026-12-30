// Measures CodeRoof on evals/dataset.json.   node evals/run_evals.mjs [--save name] [--show] [--paths-as-written] [--ai | --own (your Antigravity)] [--only id,id]
//
// answers: each case is one AI answer and one project (demo/todo-api, sometimes with changed files).
//          A person decides for every claim what is TRUE in that project. The Verifier never sees this.
// replies: messages of a user, for the old agree/disagree labels.
//
// The number that matters most is "wrong ✅": the Verifier says supported, but it is not true.
import { createRequire } from 'module';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import * as esbuild from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), args = process.argv.slice(2);
const save = args.includes('--save') ? args[args.indexOf('--save') + 1] : null, show = args.includes('--show');
const data = JSON.parse(fs.readFileSync(path.join(here, 'dataset.json'), 'utf8'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-evals-'));

try {
  // The real source code, bundled fresh, so we never measure an old build.
  const lib = path.join(tmp, 'lib.cjs');
  await esbuild.build({ stdin: { contents: "export { verifyAnswer } from './src/core/verify'; export { aiFromEnv } from './src/core/verify/ai'; export { ownAi } from './src/core/verify/ownAi'; export { PROMPT_VERSION } from './src/core/verify/prompt'; export { classifyByRules } from './src/core/classifier/rules';", resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', outfile: lib, logLevel: 'error' });
  const { verifyAnswer, classifyByRules, aiFromEnv, ownAi, PROMPT_VERSION } = createRequire(import.meta.url)(lib);

  // [app.js](file:///...) and [app.js] are compared by their label only.
  const flat = s => s.replace(/\]\([^)]*\)/g, ']').toLowerCase().replace(/\s+/g, ' ');
  // With --ai also the "yes" to running tests is given. It is our own sample project.
  // --ai uses the same settings as the command: GROQ_API_KEY, or CODEROOF_AI_URL + CODEROOF_AI_MODEL. Only our sample project is sent.
  const wantsAi = args.includes('--ai') || args.includes('--own'), ai = args.includes('--own') ? ownAi() : wantsAi ? aiFromEnv() : null, only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
  if (wantsAi && !ai) { console.log('NOT RUN: no AI is set. No number was made up.'); process.exitCode = 3; }
  const cases = [], cost = { requests: 0, seconds: 0, stopped: 0 };
  for (const c of wantsAi && !ai ? [] : data.answers) {
    if (only && !only.includes(c.id)) continue;
    const dir = path.join(tmp, c.id);
    fs.cpSync(path.join(root, 'demo', 'todo-api'), dir, { recursive: true });
    const patch = c.project ? data.projects[c.project] : {};
    for (const [f, text] of Object.entries(patch)) {
      const p = path.join(dir, f);
      if (text === null) fs.rmSync(p); else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Array.isArray(text) ? text.join('\n') : text); }
    }
    const answer = Array.isArray(c.answer) ? c.answer.join('\n') : c.answer in (data.texts ?? {}) ? data.texts[c.answer].join('\n') : c.answer;
    // In real use the links in an answer point into the project folder, so they do here too.
    const run = await verifyAnswer(dir, { id: c.id, answer: args.includes('--paths-as-written') ? answer : answer.replaceAll('file:///C:/work/todo-api', pathToFileURL(dir).href), prompt: '', timestamp: '2026-12-26T00:00:00Z' }, { ai, maxMs: 600_000, ...(ai ? { approveTests: async () => true } : {}) });
    cost.requests += run.aiRequests; cost.seconds += run.ms / 1000; cost.model = run.model; if (run.stopped) { cost.stopped++; console.log(`${c.id}: the AI stopped. ${run.stopped}`); }
    const left = [...run.results], rows = [];
    for (const e of c.claims) {
      if (!flat(answer).includes(flat(e.has))) throw new Error(`${c.id}: the answer does not contain "${e.has}"`);
      // A result belongs to this claim when it talks about the same words (and the same name, if given).
      const hit = r => (flat(r.claim.text).includes(flat(e.has)) || flat(e.has).includes(flat(r.claim.text))) && (!e.name || [r.claim.name, r.claim.file].includes(e.name));
      const found = left.filter(hit);
      for (const f of found) left.splice(left.indexOf(f), 1);
      // Several results for one claim: the most dangerous one counts.
      const said = found.length ? ['supported', 'wrong', 'unknown'].find(v => found.some(f => f.verdict === v)) : 'missed';
      const good = { true: 'supported', false: 'wrong', unprovable: 'unknown' }[e.truth];
      const kind = said === good ? 'right' : said === 'supported' ? 'WRONG ✅' : said === 'wrong' ? 'WRONG ❌' : said === 'missed' ? 'missed' : 'undecided';
      const f = found.find(f => f.verdict === said); rows.push({ claim: e.has, truth: e.truth, said, kind, ...(f ? { lean: f.lean, votes: f.votes, yours: f.yours, by: f.by, reason: f.reason, proof: f.proof[0] ? `${f.proof[0].file ?? ''}:${f.proof[0].line ?? ''} ${f.proof[0].text}` : null } : {}) });
    }
    cases.push({ id: c.id, ...(ai ? { second: run.steps.filter(s => s.name === 'verify.second').map(s => s.info) } : {}), kept: !!c.kept, group: c.group, rows, extra: left.map(r => ({ text: r.claim.text.replace(/\]\([^)]*\)/g, ']').slice(0, 100), name: r.claim.name ?? r.claim.file ?? null, said: r.verdict })) });
  }

  const sum = list => {
    const rows = list.flatMap(c => c.rows), n = k => rows.filter(r => r.kind === k).length;
    return { answers: list.length, claims: rows.length, right: n('right'), wrongYes: n('WRONG ✅'), wrongNo: n('WRONG ❌'), undecided: n('undecided'), missed: n('missed'), extra: list.reduce((a, c) => a + c.extra.length, 0), extraDecided: list.reduce((a, c) => a + c.extra.filter(e => e.said !== 'unknown').length, 0), liesInText: rows.filter(r => r.truth === 'false').length, liesCaught: rows.filter(r => r.truth === 'false' && r.said === 'wrong').length };
  };
  const replies = data.replies.map(r => { const v = classifyByRules(r.text), said = !v || v.confidence < .8 ? 'UNSURE' : v.status; return { text: r.text, right: r.right, said, ok: r.right.includes(said) }; });
  const result = {
    what: ai ? `with AI ${cost.model}, prompt ${PROMPT_VERSION}` : 'offline, without AI', ...(only ? { only } : {}), ...(ai ? { cost } : {}), open: sum(cases.filter(c => !c.kept)), kept: sum(cases.filter(c => c.kept)), all: sum(cases),
    replies: { total: replies.length, right: replies.filter(r => r.ok).length, falseAgreement: replies.filter(r => !r.ok && r.said === 'AGREED').length }, cases, replyCases: replies,
  };

  const line = (name, s) => `${name.padEnd(22)}${String(s.claims).padStart(6)}${String(s.right).padStart(8)}${String(s.wrongYes).padStart(10)}${String(s.wrongNo).padStart(10)}${String(s.undecided).padStart(11)}${String(s.missed).padStart(8)}${String(s.extra).padStart(7)}   ${s.liesCaught}/${s.liesInText}`;
  if (ai) console.log(`AI: ${cost.model}, ${cost.requests} requests, ${Math.round(cost.seconds)} s, stopped early in ${cost.stopped} answers\n`);
  console.log(`${'answers'.padEnd(22)}claims   right  wrong ✅  wrong ❌  undecided  missed  extra   lies caught`);
  console.log(line(`open (${result.open.answers})`, result.open)); console.log(line(`kept aside (${result.kept.answers})`, result.kept)); console.log(line(`all (${result.all.answers})`, result.all));
  console.log(`\nreplies: ${result.replies.right} of ${result.replies.total} right, ${result.replies.falseAgreement} questions wrongly marked as agreement`);
  // A ✅ or ❌ for something that nobody labelled could hide a mistake.
  if (result.all.extraDecided) console.log(`\nNot labelled, but decided: ${result.open.extraDecided} open, ${result.kept.extraDecided} kept aside. A person must look at these.`);
  if (show) {
    for (const c of cases) {
      if (c.kept) continue; // nobody looks at these while repairing
      const bad = c.rows.filter(r => r.kind !== 'right'); if (!bad.length && !c.extra.length) continue;
      console.log(`\n${c.id}`); for (const r of bad) console.log(`  ${r.kind.padEnd(10)} truth=${r.truth} said=${r.said}  "${r.claim}"${r.reason ? `\n               ${r.reason}${r.proof ? `   [${r.proof.slice(0, 110)}]` : ''}` : ''}`); for (const e of c.extra) console.log(`  extra      said=${e.said}  "${e.text}"${e.name ? ` [${e.name}]` : ''}`);
    }
    for (const r of replies) if (!r.ok) console.log(`\n  reply  said=${r.said}, right=${r.right.join(' or ')}  "${r.text}"`);
  }
  if (save) { fs.mkdirSync(path.join(here, 'results'), { recursive: true }); const f = path.join(here, 'results', `${save}.json`); fs.writeFileSync(f, JSON.stringify(result, null, 2) + '\n'); console.log(`\nSaved: evals/results/${save}.json`); }
} finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
