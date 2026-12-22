// Phase 11 — demo data for the judges demo. If Wi-Fi, Ollama or Antigravity's AI fails on stage, "Load Demo Data"
// fills the ledger with a realistic session (building a todo API), so the dashboard, review, replace-a-decision,
// reports and the decisions file all still work. Demo answers have ids "demo:<n>" and are removed with one command.

import { LedgerStore } from './store';
import { refreshDerived } from './topics';
import { CodeKind, Source, Turn, TurnStatus } from './types';

export const DEMO_PREFIX = 'demo:';
export const isDemo = (t: Pick<Turn, 'id'>) => t.id.startsWith(DEMO_PREFIX);

interface DemoRow {
  chat: 1 | 2;
  minAgo: number;
  prompt: string;
  answer: string;
  status: TurnStatus;
  source: Source;
  confidence?: number | null;
  reason?: string;
  suggestion?: 'AGREED' | 'DISAGREED';
  note?: string;
  kind?: CodeKind;
  files?: string[];
}

const APP_JS = "```js\nconst express = require('express');\nconst app = express();\napp.use(express.json());\n\nlet todos = [];\nlet nextId = 1;\n\napp.get('/todos', (req, res) => res.json(todos));\napp.post('/todos', (req, res) => {\n  const todo = { id: nextId++, title: req.body.title, done: false };\n  todos.push(todo);\n  res.status(201).json(todo);\n});\n\napp.listen(3000, () => console.log('API on http://localhost:3000'));\n```";

const ROWS: DemoRow[] = [
  // --- Chat 1 (yesterday): build the API
  { chat: 1, minAgo: 26 * 60, prompt: 'hi', answer: 'Hello! What would you like to build today?', status: 'OPEN', source: 'rules', reason: 'No clear reaction in your next message' },
  { chat: 1, minAgo: 26 * 60 - 2, prompt: 'build a todo REST API in express with an in-memory list',
    answer: `Here's a small Express API with an in-memory list:\n\n${APP_JS}\n\nRun it with \`node src/app.js\` and open http://localhost:3000/todos.`,
    status: 'AGREED', source: 'rules', confidence: 0.9, reason: 'You built on the answer' },
  { chat: 1, minAgo: 26 * 60 - 10, prompt: 'which database should I use for this?',
    answer: 'Use **MySQL**. It is easy to install, well documented and works with any Node ORM.\n\n- Free to run locally\n- Good fit for a simple list of todos',
    status: 'AGREED', source: 'local', confidence: 0.86, reason: 'You said "ok lets do that"' },
  { chat: 1, minAgo: 26 * 60 - 18, prompt: 'can I use mongoose to store the todos?',
    answer: 'Yes — define a `Todo` schema with Mongoose and connect with `mongoose.connect(process.env.MONGO_URL)`.',
    status: 'DISAGREED', source: 'manual', confidence: 1, reason: 'Marked by user', note: 'We decided on SQL, not MongoDB.' },
  { chat: 1, minAgo: 26 * 60 - 25, prompt: 'add validation so the title cannot be empty',
    answer: 'Added a check at the start of `POST /todos`: if `title` is missing or only spaces, the API answers **400** with `{ "error": "title is required" }`.',
    status: 'AGREED', source: 'rules', confidence: 0.85, reason: 'You said thanks' },
  { chat: 1, minAgo: 26 * 60 - 30, prompt: 'thanks', answer: "You're welcome!", status: 'OPEN', source: 'rules', reason: 'No clear reaction in your next message' },

  // --- Chat 2 (today): change of mind + things to decide
  { chat: 2, minAgo: 95, prompt: 'actually use postgres instead of mysql, it is free on Render',
    answer: 'Good choice — switch to **PostgreSQL**. Use the `pg` package (or Prisma) and read the connection string from `DATABASE_URL`, which Render gives you for free.',
    status: 'AGREED', source: 'cloud', confidence: 0.91, reason: 'You built on the answer' },
  { chat: 2, minAgo: 80, prompt: 'how should I add login?',
    answer: 'Use **JWT**: hash passwords with `bcrypt`, return a token from `POST /login`, and check it in a small middleware on every `/todos` route.',
    status: 'NEEDS_REVIEW', source: 'local', confidence: 0.62, reason: 'Probably accepted — please check', suggestion: 'AGREED' },
  { chat: 2, minAgo: 65, prompt: 'hmm, what about duplicate titles?',
    answer: 'Reject duplicates before inserting: `if (todos.some(t => t.title === title)) return res.status(409).json({ error: "already exists" })`.',
    status: 'NEEDS_REVIEW', source: 'local', confidence: 0.55, reason: 'Your reply was a question — please check', suggestion: 'AGREED' },
  { chat: 2, minAgo: 50, prompt: 'that breaks when the body is empty',
    answer: 'Use optional chaining: `const title = req.body?.title?.trim();`',
    status: 'NEEDS_REVIEW', source: 'cloud', confidence: 0.6, reason: 'Sounds like a problem report', suggestion: 'DISAGREED' },
  { chat: 2, minAgo: 40, prompt: 'should I deploy it on vercel?',
    answer: 'Vercel is made for front-ends and serverless functions. For an always-on Express API with Postgres, **Render** or **Railway** is simpler.',
    status: 'OPEN', source: 'rules', reason: 'No clear reaction in your next message' },
  { chat: 2, minAgo: 30, prompt: '/codeunderstand src/app.js', kind: 'codeunderstand', files: ['src/app.js'],
    answer: '**Files:** src/app.js\n\n## What it does\nThis file starts a small web server that keeps a list of todos in memory and lets you read and add them.\n\n## Step by step\n### src/app.js\n- `L1–3` — load Express and let it read JSON bodies.\n- `L5–6` — the list of todos and the next id.\n- `L8` — `GET /todos` sends the whole list back.\n- `L9–13` — `POST /todos` adds a todo and answers **201 Created**.\n\n## How to run or try it\n`node src/app.js`, then open http://localhost:3000/todos — you should see `[]`.\n\n## Words to know\n- **route** — a URL the server answers.\n- **JSON** — the text format the API speaks.',
    status: 'AGREED', source: 'manual', confidence: 1, reason: 'Marked by user' },
  { chat: 2, minAgo: 20, prompt: '/codereview src/app.js', kind: 'codereview', files: ['src/app.js'],
    answer: '**Files:** src/app.js\n\n## Summary\nSmall and readable, but data is lost on restart and input is not checked.\n\n## Problems\n1. **src/app.js:10** — `title` is not validated; an empty todo can be saved.\n2. **src/app.js:5** — todos live in memory, so a restart deletes them.\n\n## Smaller version\n```js\nconst title = req.body?.title?.trim();\nif (!title) return res.status(400).json({ error: \'title is required\' });\n```\nOne guard line instead of trusting the body.\n\n## Risk\nMedium — fine for a demo, not for real users.',
    status: 'OPEN', source: 'rules', reason: 'No clear reaction in your next message' },
];

/** The demo answers, timed relative to `now` so they look fresh on demo day. */
export function demoTurns(now = new Date()): Turn[] {
  return ROWS.map((r, i) => {
    const ts = new Date(now.getTime() - r.minAgo * 60_000).toISOString();
    return {
      id: `${DEMO_PREFIX}${i + 1}`,
      sessionId: `coderoof-demo-chat-${r.chat}`,
      stepIndex: i * 4,
      answerStepIndex: i * 4 + 2,
      timestamp: ts,
      prompt: r.prompt,
      answer: r.answer,
      model: 'Gemini 3 Pro (demo)',
      inputTokens: 900 + r.prompt.length * 3,
      outputTokens: Math.round(r.answer.length / 4),
      toolCalls: 0,
      status: r.status,
      source: r.source,
      confidence: r.confidence ?? null,
      reason: r.reason ?? null,
      topic: null,
      supersededById: null,
      supersedeSuggestion: null,
      note: r.note ?? null,
      capturedAt: ts,
      updatedAt: ts,
      kind: r.kind ?? null,
      files: r.files ?? [],
      suggestion: r.suggestion ?? null,
    };
  });
}

/** Removes demo answers (your real answers are never touched). Returns how many were removed. */
export function removeDemoData(store: LedgerStore): number {
  return store.purge(isDemo);
}

/** Replaces any earlier demo answers with a fresh set. Real answers stay. Returns how many were added. */
export function loadDemoData(store: LedgerStore, now = new Date()): number {
  removeDemoData(store);
  const turns = demoTurns(now);
  for (const t of turns) store.upsert(t);
  refreshDerived(store.all()); // topics + the "Postgres replaces MySQL?" question
  return turns.length;
}
