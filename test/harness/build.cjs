// Dev-only: builds browser previews of the dashboard and the sidebar menu with VS Code dark-theme colours.
// Run: node test/harness/build.cjs  → serve the extension folder and open test/harness/dashboard.html / menu.html.
// Not shipped (test/** is excluded from the .vsix). Uses the demo project's real ledger + sample rows.
const fs = require('fs');
const path = require('path');

const ext = path.join(__dirname, '..', '..');
const ts = fs.readFileSync(path.join(ext, 'src/extension/dashboardPanel.ts'), 'utf8');
const body = ts.match(/export const DASHBOARD_BODY = `([\s\S]*?)`;/)[1];
const demo = 'C:/Users/Aryan/Desktop/coderoof-demo/.coderoof/ledger.json';
const real = fs.existsSync(demo) ? JSON.parse(fs.readFileSync(demo, 'utf8')).turns : [];

const now = Date.now();
const at = (minAgo) => new Date(now - minAgo * 60e3).toISOString();
let n = 0;
const sample = (over) => ({ id: `sample:${++n}`, sessionId: 'today-chat', stepIndex: n, status: 'OPEN', source: 'rules', confidence: null, reason: null, note: null, model: 'gemini-3-pro', inputTokens: 100, outputTokens: 80, topic: null, kind: null, files: [], suggestion: null, ...over });
const turns = [
  ...real.map(t => ({ ...t, sessionId: t.sessionId || 'old' })),
  sample({ prompt: 'hi', answer: 'Hello! How can I help you today?', timestamp: at(90) }),
  sample({ id: 'db-old', prompt: 'which database should I use for the todo api?', answer: 'Use **MySQL** — easy to host.', timestamp: at(88), status: 'AGREED', source: 'manual', confidence: 1, topic: 'database' }),
  sample({ id: 'db-new', prompt: 'actually use postgres instead of mysql', answer: 'Switching to **PostgreSQL** with Prisma — better JSON support.', timestamp: at(15), status: 'AGREED', source: 'rules', confidence: 0.9, reason: 'You said thanks', topic: 'database', supersedeSuggestion: 'db-old' }),
  sample({ prompt: 'build a todo REST API in express with an in-memory list', answer: "Here's a small Express API:\n\n```js\nconst express = require('express');\nconst app = express();\napp.use(express.json());\nlet todos = [];\napp.get('/todos', (req, res) => res.json(todos));\n```\n\nRun it with `node src/app.js`.", timestamp: at(80), status: 'AGREED', source: 'rules', confidence: 0.9, reason: 'You built on it' }),
  sample({ prompt: 'add validation so the title cannot be empty', answer: 'Added a check that returns **400** when `title` is missing or blank.', timestamp: at(60), status: 'NEEDS_REVIEW', source: 'local', confidence: 0.6, reason: 'Probably accepted', suggestion: 'AGREED' }),
  sample({ prompt: 'hmm, what about duplicate titles?', answer: 'You can reject duplicates by checking `todos.some(t => t.title === title)` before inserting.', timestamp: at(40), status: 'NEEDS_REVIEW', source: 'local', confidence: 0.5, reason: 'Your reply was a question — please check', suggestion: 'AGREED' }),
  sample({ prompt: 'that breaks when the body is empty', answer: 'Good catch — use `req.body?.title`.', timestamp: at(25), status: 'NEEDS_REVIEW', source: 'cloud', confidence: 0.7, reason: 'Sounds like a problem report', suggestion: 'DISAGREED' }),
  sample({ id: 'vf-1', prompt: 'add rate limiting to the api', answer: 'Done! I installed `express-rate-limit` and all tests pass.', timestamp: at(2), status: 'NEEDS_REVIEW', source: 'rules', confidence: 0.5, verification: { at: at(1), mode: 'ai', supported: 3, wrong: 3, unknown: 1, results: [] } }),
  sample({ id: 'vf-2', prompt: 'add a search', answer: 'Added a search.', timestamp: at(2), status: 'NEEDS_REVIEW', source: 'rules', confidence: 0.5, verification: { at: at(1), mode: 'ai', supported: 5, wrong: 0, unknown: 0, results: [] } }),
  sample({ id: 'wr-1', prompt: 'Make a todo app with login, search, dark mode, form validation and tests. Tell me everything you did.', answer: 'I built **Taskflow**.', timestamp: at(1), wrote: ['src/auth.js', 'src/store.js', 'src/validation.js', 'src/app.js', 'public/index.html', 'public/styles.css', 'public/app.js', 'test/auth.test.js', 'test/validation.test.js', 'test/app.test.js'] }),
  sample({ prompt: 'thanks', answer: "You're welcome!", timestamp: at(20) }),
  sample({ id: 'ev-1', prompt: 'add a /health endpoint', answer: 'Add this:\n\n```js\napp.get(\'/health\', (req, res) => res.json({ ok: true }));\n```', timestamp: at(5), status: 'AGREED', source: 'evidence', confidence: 0.99, reason: 'Its code is in src/app.js (4 of 4 lines)', evidence: { file: 'src/app.js', matched: 4, total: 4, at: at(4), awaitingReply: false, removedAt: null } }),
  sample({ id: 'ev-2', prompt: 'add rate limiting', answer: 'Use this:\n\n```js\nconst rateLimit = require(\'express-rate-limit\');\n```', timestamp: at(3), status: 'NEEDS_REVIEW', source: 'evidence', confidence: 0.6, suggestion: 'DISAGREED', reason: 'Its code was taken out of src/app.js again — did it not work?', evidence: { file: 'src/app.js', matched: 0, total: 4, at: at(2), awaitingReply: false, removedAt: at(1) } }),
  sample({ id: 'cu-old', prompt: '/codeunderstand src/app.js', answer: '**Files:** src/app.js\n\n## What it does\nAn OLDER explanation of the server.', timestamp: at(70), status: 'NEEDS_REVIEW', source: 'local', confidence: 0.5, reason: 'Not sure', suggestion: 'AGREED', kind: 'codeunderstand', files: ['src/app.js'] }),
  sample({ id: 'cb-1', prompt: '/codebase-understand', answer: '## How it fits together\nA small to-do API.\n\n### src/app.js\nStarts the in-memory server.\n\n### src/db.js\nThe data layer: query, findTodo, addTodo.\n\n### src/config.js\nPort and database settings.', timestamp: at(1), status: 'AGREED', source: 'manual', confidence: 1, kind: 'codebase-understand', fileVerdicts: { 'src/db.js': 'DISAGREED' } }),
  sample({ prompt: '/codeunderstand src/app.js', answer: '**Files:** src/app.js\n\n## What it does\nStarts a small web server and answers `GET /todos`.', timestamp: at(10), status: 'OPEN', source: 'rules', reason: 'No clear reaction in your next message', kind: 'codeunderstand', files: ['src/app.js'] }),
];
const chatter = t => /^(hi|thanks|ok)$/.test(t.prompt.trim().toLowerCase()) && t.answer.length < 400 && !t.answer.includes('```');
const order = ['AGREED', 'DISAGREED', 'OPEN', 'NEEDS_REVIEW', 'SUPERSEDED'];
const counts = Object.fromEntries(order.map(k => [k, turns.filter(t => t.status === k).length]));
turns.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
const chats = {};
for (const t of [...turns].reverse()) if (!chats[t.sessionId] && !chatter(t)) chats[t.sessionId] = t.prompt.slice(0, 60);
const dTurns = turns.map(t => ({ id: t.id, sessionId: t.sessionId, chatter: chatter(t), suggestion: t.status === 'NEEDS_REVIEW' ? t.suggestion || null : null, status: t.status, source: t.source, confidence: t.confidence, reason: t.reason, prompt: t.prompt, answer: t.answer, answerTruncated: false, note: t.note, timestamp: t.timestamp, model: t.model, tokens: 0, kind: t.kind || null, files: t.files || [], wrote: t.wrote || [], topic: t.topic,
  replaces: t.supersedeSuggestion ? (o => ({ id: o.id, prompt: o.prompt, date: o.timestamp }))(turns.find(x => x.id === t.supersedeSuggestion)) : null, replacedBy: null,
  newerId: t.id === 'cu-old' ? turns.find(x => x.kind === 'codeunderstand' && x.id !== 'cu-old').id : null,
  changedFiles: t.kind === 'codeunderstand' && t.id !== 'cu-old' ? ['src/app.js'] : [], deletedFiles: [],
  evidence: t.evidence ? { file: t.evidence.file, matched: t.evidence.matched, total: t.evidence.total, removed: !!t.evidence.removedAt } : null, verified: t.verification ? { supported: t.verification.supported, wrong: t.verification.wrong, unknown: t.verification.unknown } : null,
  ...(t.prompt === 'add rate limiting' ? { verified: { supported: 3, wrong: 1, unknown: 0, found: 2, text: '❌ 1 wrong · ✅ 3 true · 🚧 2 places in the new code to look at' }, deep: { text: 'you agreed to 8 things: 5 done, 3 not or only partly · 5 problems (1 serious)', reading: false, bad: true }, repair: true, suggestions: true } : {}),
  fileSummaries: t.kind === 'codebase-understand' ? [...t.answer.matchAll(/^### (.+)$/gm)].map(m => ({ path: m[1], verdict: (t.fileVerdicts || {})[m[1]] || null })) : null }));
const state = {
  project: 'coderoof-demo', recording: true, counts, total: turns.length, codeCount: turns.filter(t => t.kind).length,
  chatterCount: dTurns.filter(t => t.chatter).length, replaceCount: dTurns.filter(t => t.replaces).length, decisionsFile: '.agents/rules/coderoof-decisions.md', suggestionCount: dTurns.filter(t => t.suggestion && !t.newerId).length, chats, turns: dTurns,
  classifier: { mode: 'auto', description: 'Rules + Local AI (qwen2.5:3b)' },
  account: { signedIn: false, email: null, plan: null, used: null, limit: null, state: 'off' },
  sentToday: [{ ts: at(30), preview: 'Use StringBuilder to reverse… → thanks, that worked' }],
  commands: [['/report', 'Summary in chat'], ['/report-pdf', 'Save the agreed-only PDF'], ['/codeunderstand', 'Explain code for a beginner'], ['/codereview', 'Review with local numbers']].map(([name, what]) => ({ name, what })),
  generatedAt: new Date().toISOString(),
};
const dark = ':root{--vscode-editor-background:#1f1f1f;--vscode-foreground:#cccccc;--vscode-descriptionForeground:#9d9d9d;--vscode-panel-border:#2b2b2b;--vscode-sideBar-background:#181818;--vscode-list-hoverBackground:#2a2d2e;--vscode-list-activeSelectionBackground:#04395e;--vscode-input-background:#313131;--vscode-input-border:#3c3c3c;--vscode-button-background:#0078d4;--vscode-button-foreground:#ffffff;--vscode-focusBorder:#0078d4;--vscode-textCodeBlock-background:#2b2b2b;--vscode-badge-background:#616161;--vscode-font-family:"Segoe UI",sans-serif;--vscode-editor-font-family:Consolas,monospace}';
const files = [
  { path: 'src/app.js', kind: 'changed', added: 2, removed: 1, cut: 0, oldUnknown: false, secret: false, now: 'same', rows: [[' ', 1, 1, "const express = require('express');"], ['-', 2, null, 'const todos = [];'], ['+', null, 2, "const store = require('./store');"], ['+', null, 3, "const auth = require('./auth');"], [' ', 3, 4, ''], ['@', null, null, '']] },
  { path: 'src/auth.js', kind: 'new', added: 2, removed: 0, cut: 0, oldUnknown: false, secret: false, now: 'different', rows: [['+', null, 1, "const crypto = require('node:crypto');"], ['+', null, 2, 'module.exports = {};']] },
];
const fake = (reply) => `<script>window.__log=[];window.acquireVsCodeApi=()=>({postMessage:m=>{window.__log.push(m);if(m.type==='ready')setTimeout(()=>window.postMessage({type:'state',state:${reply}},'*'));if(m.type==='code')setTimeout(()=>window.postMessage({type:'code',id:m.id,files:window.__files||${JSON.stringify(files)}},'*'),50);},getState:()=>null,setState:()=>{}});</script>`;

fs.writeFileSync(path.join(__dirname, 'dashboard.html'), `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>CodeRoof dashboard preview</title>
<style>${dark}</style><link rel="stylesheet" href="../../media/dashboard/dashboard.css"></head><body>${body}
${fake(JSON.stringify(state))}<script src="../../media/dashboard/dashboard.js"></script></body></html>`);

const menuState = { autopilot: { on: !process.argv.includes('--off'), line: process.argv.includes('--off') ? 'Checks by itself, speaks up only when it matters' : 'Deep check: nothing serious (login and access)' }, version: require('../../package.json').version, connected: true, project: 'coderoof-demo', recording: true, counts, total: turns.length, mode: 'Rules + Local AI (qwen2.5:3b)', account: null };
fs.writeFileSync(path.join(__dirname, 'menu.html'), `<!DOCTYPE html><html><head><meta charset="utf-8"><title>CodeRoof menu preview</title>
<link rel="stylesheet" href="../../media/dashboard/menu.css"><style>${dark} html{background:#181818} body{width:300px;border-right:1px solid #2b2b2b;min-height:100vh}</style></head>
<body><div id="root"></div>${fake(JSON.stringify(menuState))}<script src="../../media/dashboard/menu.js"></script></body></html>`);
console.log('built', turns.length, 'answers');
