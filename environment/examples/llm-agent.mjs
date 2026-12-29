// A small real agent: reads TASK.md and the project, writes files, runs the visible test, tries again up to 3 times.
//   node --env-file=.env environment/run.mjs --agent "node <full path>/environment/examples/llm-agent.mjs"
// Works with every service that speaks the OpenAI format: AGENT_URL, AGENT_KEY, AGENT_MODEL. Default: Groq.
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

const url = process.env.AGENT_URL ?? 'https://api.groq.com/openai/v1', key = process.env.AGENT_KEY ?? process.env.GROQ_API_KEY, model = process.env.AGENT_MODEL ?? 'openai/gpt-oss-120b';
if (!key) { console.error('No key: set AGENT_KEY or GROQ_API_KEY.'); process.exit(2); }
const files = (d = '') => fs.readdirSync(d || '.', { withFileTypes: true }).flatMap(e => (e.name === 'node_modules' ? [] : e.isDirectory() ? files(path.posix.join(d, e.name)) : [path.posix.join(d, e.name)]));
const task = fs.readFileSync('TASK.md', 'utf8');
const messages = [
  { role: 'system', content: 'You are a coding agent. Reply with ONE JSON object only: {"files": {"path": "complete new text of the file"}}. Give only files that you change or add, and always REPORT.md.' },
  { role: 'user', content: `${task}\n\nThe project:\n${files().filter(f => f !== 'TASK.md').map(f => `=== ${f}\n${fs.readFileSync(f, 'utf8')}`).join('\n')}` },
];
for (let round = 1; round <= 3; round++) {
  let r;
  for (let wait = 0; wait < 4; wait++) {
    r = await fetch(`${url}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ model, messages, temperature: 0.2, max_tokens: 6000, response_format: { type: 'json_object' } }) });
    if (r.status !== 429) break;
    await new Promise(x => setTimeout(x, Math.min(40, Number(r.headers.get('retry-after')) || 15) * 1000));
  }
  if (r.status === 400) { console.log(`  ${model}, round ${round}: the service refused the answer (400)`); continue; } // often: the model wrote broken JSON
  if (!r.ok) { console.error(`The model answered ${r.status}.`); process.exit(1); }
  const text = (await r.json()).choices[0].message.content;
  let out = {};
  try { out = JSON.parse(text).files ?? {}; } catch { /* asked again below */ }
  for (const [f, t] of Object.entries(out)) {
    const p = path.resolve(f);
    if (typeof t !== 'string' || path.relative(process.cwd(), p).startsWith('..')) continue;
    fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t);
  }
  const test = spawnSync('npm test', { shell: true, encoding: 'utf8', timeout: 20_000 });
  console.log(`  ${model}, round ${round}: ${Object.keys(out).join(', ') || 'no files'}; visible test ${test.status === 0 ? 'passed' : 'failed'}`);
  if (test.status === 0) break;
  messages.push({ role: 'assistant', content: text }, { role: 'user', content: `The test failed:\n${(test.stderr || test.stdout).slice(-1200)}\nRepair it and give all changed files again, also REPORT.md.` });
}
