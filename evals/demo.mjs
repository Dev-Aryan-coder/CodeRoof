// One full check of our invented sample project: an AI answer with five claims, and three of them are not true.
//   npm run demo
// Works without any key. With GROQ_API_KEY in .env also the AI reads the code. With FI_API_KEY and FI_SECRET_KEY the
// whole run is sent to Future AGI, step by step and with text (only this sample project, nothing else).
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
try { process.loadEnvFile(path.join(root, '.env')); } catch { /* no .env: fine */ }
try {
  const lib = path.join(tmp, 'lib.cjs');
  await esbuild.build({ stdin: { contents: "export { verifyAnswer } from './src/core/verify'; export { aiFromEnv } from './src/core/verify/ai'; export { renderRun } from './src/core/verify/render'; export { openTracer } from './src/core/telemetry';", resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', outfile: lib, logLevel: 'error' });
  const { verifyAnswer, aiFromEnv, renderRun, openTracer } = createRequire(import.meta.url)(lib);
  const dir = path.join(tmp, 'todo-api'); fs.cpSync(path.join(root, 'demo/todo-api'), dir, { recursive: true });
  const file = path.join(dir, 'src/app.js'), before = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const after = before.replace("app.get('/todos', (req, res) => res.json(todos));", "app.get('/todos', (req, res) => {\n  const q = String(req.query.q || '').trim().toLowerCase();\n  res.json(q ? todos.filter(t => t.title.toLowerCase().includes(q)) : todos);\n});");
  fs.writeFileSync(file, after);
  const turn = { id: 'demo:trace', answer: ANSWER, prompt: 'add a search', timestamp: new Date(Date.now() - 60_000).toISOString() };
  const { tracer, note } = openTracer(dir, path.join(root, 'dist'), { ...process.env, CODEROOF_TRACE_CONTENT: 'demo' });
  if (note) throw new Error(note);
  const ai = aiFromEnv();
  const run = await verifyAnswer(dir, turn, { tracer, ai, files: [{ path: 'src/app.js', existed: true, before, after, edits: [], onlyEdits: false }] });
  await tracer.finish();
  console.log(`The AI said:\n${ANSWER}\n`);
  console.log(renderRun(run, turn, { trace: true }));
  if (!ai) console.log('\nNo AI key: only the program checked. Put GROQ_API_KEY into .env, and the open claims are read by two AI models.');
  console.log(!tracer.on ? '\nNot sent to Future AGI (no FI_API_KEY and FI_SECRET_KEY).' : '\nSent. Look at https://app.futureagi.com/dashboard/observe → coderoof-verifier → coderoof.verify');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
