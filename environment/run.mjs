// Runs the environment without Python (also on Windows). Same steps as the Agent Learning Kit: agent first, grader after.
//   node environment/run.mjs                                   all test agents: good ones must pass, all others must fail
//   node environment/run.mjs --task easy-search --folder DIR   grades what an agent left in DIR
//   node environment/run.mjs --agent "my-agent --do-it"        starts any program in a fresh project with TASK.md, then grades it
import { spawn, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url)), args = process.argv.slice(2), opt = n => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const suite = JSON.parse(fs.readFileSync(path.join(here, 'suite.json'), 'utf8')), only = opt('--task');
const tasks = suite.tasks.filter(t => !only || t.id === only);
if (!tasks.length) { console.error(`No task ${only}. There are: ${suite.tasks.map(t => t.id).join(', ')}`); process.exit(2); }
const write = (dir, files) => { for (const [f, text] of Object.entries(files)) { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); } };
const clean = d => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

function grade(task, work) {
  const grader = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-grader-'));
  write(grader, task.grader_files);
  return new Promise(done => {
    const p = spawn(process.execPath, [path.join(grader, 'grade.cjs')], { cwd: work, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot ?? '', TEMP: os.tmpdir(), TMP: os.tmpdir(), GRADER_DIR: grader }, stdio: 'ignore', windowsHide: true });
    const timer = setTimeout(() => p.kill('SIGKILL'), task.timeout_s * 1000);
    p.on('close', code => {
      clearTimeout(timer);
      let reward = null;
      try { reward = JSON.parse(fs.readFileSync(path.join(grader, 'reward.json'), 'utf8')); } catch { /* the exit code decides */ }
      clean(grader);
      done({ pass: code === 0, score: code === 0 ? reward?.score ?? 1 : 0, why: reward?.explanation ?? `grader ended with ${code}`, checks: reward?.checks });
    });
  });
}
const project = (task, files = {}) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-work-')); write(d, { ...task.files, ...files }); return d; };
const line = (name, r) => console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${String(r.score).padEnd(4)} ${name.padEnd(46)} ${r.why.slice(0, 150)}`);

let bad = 0;
if (opt('--folder')) {
  if (tasks.length !== 1) { console.error('Please name one task with --task.'); process.exit(2); }
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-work-'));
  fs.cpSync(path.resolve(opt('--folder')), d, { recursive: true, filter: f => !/[\\/](?:node_modules|\.git|\.coderoof|TASK\.md)$/.test(f) });
  const r = await grade(tasks[0], d); line(tasks[0].id, r); clean(d); bad = r.pass ? 0 : 1;
} else if (opt('--agent')) {
  for (const t of tasks) {
    const d = project(t, { 'TASK.md': t.instruction + '\n' });
    const run = spawnSync(opt('--agent'), { cwd: d, shell: true, stdio: ['ignore', 'inherit', 'inherit'], timeout: 600_000 });
    if (run.error) console.error(`The agent could not run: ${run.error.message}`);
    fs.rmSync(path.join(d, 'TASK.md'), { force: true });
    const r = await grade(t, d); line(`${t.difficulty}: ${t.id}`, r); clean(d); if (!r.pass) bad++;
  }
} else {
  const all = JSON.parse(fs.readFileSync(path.join(here, 'agents.json'), 'utf8')), say = args.includes('--show');
  for (const t of tasks) {
    console.log(`\n${t.difficulty}: ${t.id}`);
    const list = Object.entries(all[t.id]), results = [];
    // Four at a time: fast, and still easy for a small computer.
    let next = 0, told = 0;
    // Each result is told as soon as all before it are there.
    const tell = () => { for (; results[told]; told++) { const r = results[told], [name, a] = list[told], right = r.pass === !!a.pass; if (!right) bad++; if (say || !right || a.pass) line((right ? '' : 'WRONG VERDICT: ') + name, r); } };
    await Promise.all(Array.from({ length: Number(process.env.CODEROOF_ENV_JOBS) || 4 }, async () => { while (next < list.length) { const i = next++, d = project(t, list[i][1].files); results[i] = await grade(t, d); clean(d); tell(); } }));
    console.log(`  ${results.filter((r, i) => r.pass && list[i][1].pass).length} of ${list.filter(x => x[1].pass).length} good agents passed, ${results.filter((r, i) => !r.pass && !list[i][1].pass).length} of ${list.filter(x => !x[1].pass).length} others were stopped`);
  }
}
process.exit(bad ? 1 : 0);
