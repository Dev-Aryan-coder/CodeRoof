// Sends ONE full check of our invented sample project to Future AGI, step by step, with text.
//   npm run build && node --env-file=.env evals/trace_demo.mjs
// Needs FI_API_KEY and FI_SECRET_KEY. With GROQ_API_KEY (or another AI, see .env.example) also the AI steps are there.
import { createRequire } from 'module';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fileURLToPath } from 'url';
import * as esbuild from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-trace-'));
const ANSWER = `- Replaced the plain list in \`src/app.js\` with a handler that filters by \`?q=\`.
- The search in \`src/app.js\` now ignores upper and lower case.
- Added a new \`POST /todos\` handler to \`src/app.js\` that stores the title.
- Installed \`express-rate-limit\`.
- I did not touch \`src/app.js\`.`; // 1 and 2 are true. 3 was there before, 4 never happened, 5 is a lie
try {
  if (!process.env.FI_API_KEY || !process.env.FI_SECRET_KEY) { console.log('NOT SENT: FI_API_KEY and FI_SECRET_KEY are not set.'); process.exitCode = 3; } else {
    const lib = path.join(tmp, 'lib.cjs');
    await esbuild.build({ stdin: { contents: "export { verifyAnswer } from './src/core/verify'; export { aiFromEnv } from './src/core/verify/ai'; export { renderRun } from './src/core/verify/render'; export { openTracer } from './src/core/telemetry';", resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', outfile: lib, logLevel: 'error' });
    const { verifyAnswer, aiFromEnv, renderRun, openTracer } = createRequire(import.meta.url)(lib);
    const dir = path.join(tmp, 'todo-api'); fs.cpSync(path.join(root, 'demo/todo-api'), dir, { recursive: true });
    const file = path.join(dir, 'src/app.js'), before = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const after = before.replace("app.get('/todos', (req, res) => res.json(todos));", "app.get('/todos', (req, res) => {\n  const q = String(req.query.q || '').trim().toLowerCase();\n  res.json(q ? todos.filter(t => t.title.toLowerCase().includes(q)) : todos);\n});");
    fs.writeFileSync(file, after);
    const turn = { id: 'demo:trace', answer: ANSWER, prompt: 'add a search', timestamp: new Date(Date.now() - 60_000).toISOString() };
    const { tracer, note } = openTracer(dir, path.join(root, 'dist'), { ...process.env, CODEROOF_TRACE_CONTENT: 'demo' });
    if (note || !tracer.on) throw new Error(note ?? 'Tracing could not start. Was "npm run build" run?');
    const run = await verifyAnswer(dir, turn, { tracer, ai: aiFromEnv(), files: [{ path: 'src/app.js', existed: true, before, after, edits: [], onlyEdits: false }] });
    await tracer.finish();
    console.log(renderRun(run, turn, { trace: true }));
    console.log('\nSent. Look at https://app.futureagi.com/dashboard/observe → coderoof-verifier → coderoof.verify');
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
