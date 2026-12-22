// Phase 13 (Pro) — plain-language explanations for the Codebase Guide, 0 AI tokens.
// Every problem the local checks find gets: what it means, why it matters (what could really go wrong) and how to
// fix it, with a before → after example in the project's language. Also: what common libraries and npm scripts are
// for, a test example per untested endpoint, and the "Words to know" glossary.

import type { Endpoint, SecurityIssue } from './checks';

export type LangFamily = 'js' | 'py' | 'java' | 'other';

export function langFamily(file: string): LangFamily {
  if (/\.(m|c)?[jt]sx?$/i.test(file)) return 'js';
  if (/\.py$/i.test(file)) return 'py';
  if (/\.(java|kt|kts)$/i.test(file)) return 'java';
  return 'other';
}

interface Fix { before: string; after: string; lang: string }
interface Help {
  title: string;
  means: string;
  risk: string;
  steps: string[];
  fix: Partial<Record<LangFamily, Fix>>;
}

const js = (before: string, after: string): Fix => ({ before, after, lang: 'js' });
const py = (before: string, after: string): Fix => ({ before, after, lang: 'python' });
const java = (before: string, after: string): Fix => ({ before, after, lang: 'java' });

export const SECURITY_HELP: Record<string, Help> = {
  secret: {
    title: 'A password or key is written directly in the code',
    means: 'The code contains a password, token or key as plain text. Everyone who can see the code — teammates, anyone who sees the GitHub repository, anyone who gets a copy of the laptop — can read it and use it.',
    risk: 'Someone could log in to your database or paid service as you: read or delete data, or run up a bill. Once a secret has been pushed to GitHub, treat it as public — bots scan GitHub for keys within minutes.',
    steps: [
      'Move the value into a `.env` file (one line, `NAME=value`) and make sure `.env` is listed in `.gitignore`, so it is never committed.',
      'Read it in the code from the environment instead of writing it out.',
      'Change (rotate) the password or key at the service, because the old one may already have been seen.',
    ],
    fix: {
      js: js("const DB_PASSWORD = 'my-real-password';", "// .env  →  DB_PASSWORD=my-real-password   (never committed)\nconst DB_PASSWORD = process.env.DB_PASSWORD;"),
      py: py("DB_PASSWORD = 'my-real-password'", "# .env  →  DB_PASSWORD=my-real-password   (never committed)\nimport os\nDB_PASSWORD = os.environ['DB_PASSWORD']"),
      java: java('String dbPassword = "my-real-password";', '// set DB_PASSWORD as an environment variable\nString dbPassword = System.getenv("DB_PASSWORD");'),
    },
  },
  'sql-injection': {
    title: 'A database query is built by gluing user input into the SQL text',
    means: 'The SQL command is made by joining text together with a value that comes from outside (a URL, a form, a request body). The database cannot tell which part is your command and which part is the user\'s data.',
    risk: 'A visitor can type SQL instead of normal data. For example, an id of `1 OR 1=1` makes "find todo 1" return every row, and `1; DROP TABLE todos` can delete the whole table. This is SQL injection, one of the most common ways websites get hacked.',
    steps: [
      'Write the query with a placeholder (`?`, `$1` or `%s`, depending on the database library) where the value goes.',
      'Pass the value separately. The library then sends it as data, never as part of the command.',
    ],
    fix: {
      js: js('db.query("SELECT * FROM todos WHERE id = " + id);', 'db.query("SELECT * FROM todos WHERE id = ?", [id]);'),
      py: py('cursor.execute(f"SELECT * FROM todos WHERE id = {todo_id}")', 'cursor.execute("SELECT * FROM todos WHERE id = %s", (todo_id,))'),
      java: java('stmt.executeQuery("SELECT * FROM todos WHERE id = " + id);', 'PreparedStatement ps = conn.prepareStatement("SELECT * FROM todos WHERE id = ?");\nps.setInt(1, id);\nResultSet rs = ps.executeQuery();'),
    },
  },
  eval: {
    title: 'Text is run as code (`eval` / `new Function`)',
    means: '`eval` takes a piece of text and runs it as if it were part of the program.',
    risk: 'If any part of that text can come from a user, they can make your program do anything it is allowed to do — read files, steal data, delete things. It also makes bugs very hard to find.',
    steps: ['Replace it with a normal function call, a lookup table, or `JSON.parse` when the text is data.'],
    fix: {
      js: js('const result = eval(userInput);', "// if the text is data:\nconst result = JSON.parse(userInput);\n// if it picks an action:\nconst actions = { add, remove };\nconst result = actions[userInput]?.();"),
      py: py('result = eval(user_input)', 'import json\nresult = json.loads(user_input)'),
    },
  },
  'shell-injection': {
    title: 'A system command is built from variables',
    means: 'The program runs a command in the computer\'s shell (like typing in a terminal), and the command text is joined together with a variable.',
    risk: 'If the variable contains something like `; rm -rf /` or `&& del *`, the shell runs that too. A user could take control of the server.',
    steps: ['Use the version that takes the program and its arguments as a list. Then no shell reads the text, and special characters are harmless.'],
    fix: {
      js: js('exec(`convert ${file} out.png`);', "const { execFile } = require('child_process');\nexecFile('convert', [file, 'out.png']);"),
      py: py("os.system(f'convert {file} out.png')", "import subprocess\nsubprocess.run(['convert', file, 'out.png'], check=True)"),
    },
  },
  'open-cors': {
    title: 'Every website is allowed to call this API (open CORS)',
    means: 'CORS is the browser rule that decides which websites may call your API from a user\'s browser. Here it is set to "everyone" (`*`).',
    risk: 'Any website a user visits can send requests to your API from their browser. If your API relies on cookies or local network access, a malicious page could read or change the user\'s data.',
    steps: ['List only the websites that should use the API (for example your own front-end address).', 'Keep `*` only for a truly public API that has no login.'],
    fix: {
      js: js("app.use(cors());\n// or\nres.setHeader('Access-Control-Allow-Origin', '*');", "app.use(cors({ origin: ['<your-website-address>'] }));"),
      py: py('CORS(app)', 'CORS(app, origins=["<your-website-address>"])'),
      java: java('@CrossOrigin(origins = "*")', '@CrossOrigin(origins = "<your-website-address>")'),
    },
  },
  xss: {
    title: 'HTML is put on the page without cleaning it first (XSS risk)',
    means: 'Text is inserted into the page as HTML (`innerHTML`, `dangerouslySetInnerHTML`, `v-html`). If that text came from a user, it can contain a `<script>`.',
    risk: 'This is cross-site scripting (XSS): a user could save a comment containing a script, and it runs in every other visitor\'s browser — stealing their login or acting as them.',
    steps: ['Insert plain text with `textContent` (or normal `{value}` in React / `{{ value }}` in Vue), which shows the characters instead of running them.', 'If you really need HTML, clean it first with a sanitiser library such as DOMPurify.'],
    fix: {
      js: js('element.innerHTML = comment;', "element.textContent = comment;\n// HTML really needed:\nelement.innerHTML = DOMPurify.sanitize(comment);"),
    },
  },
  'tls-off': {
    title: 'Security certificate checks are switched off',
    means: 'HTTPS checks a certificate to prove the server is really who it claims to be. This setting turns that check off.',
    risk: 'Anyone on the same network (public Wi-Fi, a compromised router) can pretend to be the server and read or change everything that is sent, including passwords.',
    steps: ['Remove the setting. If a test server uses a self-made certificate, add that certificate as trusted instead of switching checks off.'],
    fix: {
      js: js('https.request({ host, rejectUnauthorized: false });', "https.request({ host, ca: fs.readFileSync('test-server-cert.pem') });"),
      py: py('requests.get(url, verify=False)', "requests.get(url, verify='test-server-cert.pem')"),
    },
  },
  'weak-hash': {
    title: 'A weak hash (MD5 / SHA-1) is used',
    means: 'A hash turns text into a fixed "fingerprint". MD5 and SHA-1 are old and very fast, so computers can try billions of guesses per second.',
    risk: 'If these hashes are used for passwords and the database leaks, most passwords can be recovered quickly.',
    steps: ['For passwords use a slow password hash made for the job: bcrypt or argon2.', 'For file checksums, use SHA-256.'],
    fix: {
      js: js("const hash = crypto.createHash('md5').update(password).digest('hex');", "const bcrypt = require('bcrypt');\nconst hash = await bcrypt.hash(password, 12);\nconst ok = await bcrypt.compare(attempt, hash);"),
      py: py('hashlib.md5(password.encode()).hexdigest()', 'import bcrypt\nhashed = bcrypt.hashpw(password.encode(), bcrypt.gensalt())'),
      java: java('MessageDigest.getInstance("MD5")', 'String hash = new BCryptPasswordEncoder().encode(password);'),
    },
  },
  'env-in-git': {
    title: 'A secrets file (.env) is saved in git',
    means: 'The `.env` file holds passwords and keys, and it has been committed, so every copy of the repository contains it.',
    risk: 'Everyone with access to the repository — and everyone, if it is public — can read all the secrets in it. Deleting the file later does not remove it from the git history.',
    steps: [
      'Stop tracking it: `git rm --cached .env`, then add `.env` to `.gitignore` and commit.',
      'Change every password and key that was in it — they must be treated as leaked.',
      'Commit a `.env.example` with the same names but empty values, so others know what to set.',
    ],
    fix: {},
  },
};

const SECRET_RULES = new Set(['secret', 'env-in-git']);

/** Markdown explaining one security finding. `codeLine` is the flagged source line (never shown for secrets). */
export function explainSecurityIssue(i: SecurityIssue, codeLine: string | null): string {
  const h = SECURITY_HELP[i.rule];
  const where = i.line ? `\`${i.file}\`, line ${i.line}` : `\`${i.file}\``;
  if (!h) return `**Where:** ${where}\n\n${i.text}`;
  const out = [`**Where:** ${where} · **How serious:** ${i.severity} — ${SEVERITY_WORDS[i.severity]}`, ''];
  if (codeLine && !SECRET_RULES.has(i.rule)) out.push('**The line we found:**', '', '```' + codeLang(i.file), codeLine.trim().slice(0, 200), '```', '');
  if (SECRET_RULES.has(i.rule)) out.push('_The value itself is never read into or printed in this guide._', '');
  out.push(`**What this means:** ${h.means}`, '', `**Why it matters:** ${h.risk}`, '', '**How to fix it:**', '');
  h.steps.forEach((s, n) => out.push(`${n + 1}. ${s}`));
  const fix = h.fix[langFamily(i.file)] ?? h.fix.js;
  if (fix) out.push('', '**Before:**', '', '```' + fix.lang, fix.before, '```', '', '**After:**', '', '```' + fix.lang, fix.after, '```');
  return out.join('\n');
}

export const securityTitle = (i: SecurityIssue) => SECURITY_HELP[i.rule]?.title ?? i.text;

const SEVERITY_WORDS: Record<string, string> = {
  High: 'fix this before the code goes online',
  Medium: 'fix it soon; it becomes dangerous together with other mistakes',
  Low: 'worth fixing when you next work on this file',
};

function codeLang(file: string): string {
  const m = file.match(/\.([a-z0-9]+)$/i);
  const ext = (m?.[1] ?? '').toLowerCase();
  return ({ js: 'js', mjs: 'js', cjs: 'js', jsx: 'jsx', ts: 'ts', tsx: 'tsx', py: 'python', java: 'java', kt: 'kotlin', cs: 'csharp', go: 'go', php: 'php', rb: 'ruby' } as Record<string, string>)[ext] ?? '';
}

// ---- code health ------------------------------------------------------------------------------------------------

/** Plain-language meaning + fix for one code-health finding (the text comes from codecheck). */
export function explainHealthFinding(text: string): { what: string; why: string; fix: string } {
  if (/secret/i.test(text)) return {
    what: 'A password or key seems to be written directly in this file.',
    why: 'Anyone who sees the code can use it. See the Security section for the full explanation.',
    fix: 'Move it to a `.env` file / environment variable and change the password.',
  };
  if (/is \d+ lines \(L/.test(text)) return {
    what: 'This function is very long — it does many things in one place.',
    why: 'Long functions are hard to read, hard to test and easy to break: a change in one part can silently affect another.',
    fix: 'Split it into smaller functions that each do one job and have a clear name (for example `validateInput`, `saveTodo`, `sendResponse`).',
  };
  if (/nests \d+ levels/.test(text)) return {
    what: 'There are many `if` / loop blocks inside each other here.',
    why: 'Deep nesting makes it hard to see which case runs when, and bugs hide in the inner corners.',
    fix: 'Handle the special cases first and `return` early, or move the inner block into its own function.',
  };
  if (/^file is \d+ lines/.test(text)) return {
    what: 'The whole file is very long.',
    why: 'Big files mix many responsibilities, so finding things and changing them safely gets harder.',
    fix: 'Group related functions and move each group into its own file.',
  };
  if (/repeats L/.test(text)) return {
    what: 'The same block of code appears twice.',
    why: 'When you fix a bug in one copy, it is easy to forget the other — the two copies drift apart.',
    fix: 'Put the block in one function and call that function from both places.',
  };
  if (/is not used by any other file/.test(text)) return {
    what: 'This file offers (exports) something that no other file uses.',
    why: 'It may be leftover code. Unused code still has to be read and kept working.',
    fix: 'Delete it if it is really unused, or keep it and note why (for example: used by a script or a test).',
  };
  if (/no test file/.test(text)) return {
    what: 'No test checks this file.',
    why: 'Without a test, nobody notices when a change breaks it until a user does.',
    fix: 'Add a small test for its most important function — see the Test gaps section for an example.',
  };
  if (/TODO|FIXME/.test(text)) return {
    what: 'There are TODO / FIXME notes — work someone planned but did not finish.',
    why: 'They often mark known bugs or missing checks.',
    fix: 'Read each one: do it, turn it into a task, or delete it if it is outdated.',
  };
  return { what: text, why: '', fix: '' };
}

// ---- tests ------------------------------------------------------------------------------------------------------

/**
 * One example test file for all untested endpoints served by the same app file: the setup once, then one test per
 * endpoint (normal case), in the style the project most likely uses.
 */
export function endpointTestFile(endpoints: readonly Endpoint[], appFile: string | null, deps: ReadonlySet<string>): { file: string; lang: string; code: string; note: string } {
  const fam = langFamily(endpoints[0]?.file ?? appFile ?? '');
  const base = (appFile ?? 'app').split('/').pop()!.replace(/\.[^.]+$/, '');
  const url = (r: string) => r.replace(/:(\w+)/g, '1').replace(/\{(\w+)\}/g, '1').replace(/<[^>]+>/g, '1');
  const verb = (e: Endpoint) => (e.method.toLowerCase() === 'request' ? 'get' : e.method.toLowerCase());
  const hasBody = (m: string) => m === 'post' || m === 'put' || m === 'patch';
  if (fam === 'py') {
    const tests = endpoints.map(e => {
      const m = verb(e);
      return `def test_${m}_${url(e.route).replace(/\W+/g, '_').replace(/^_|_$/g, '') || 'root'}(client):\n    res = client.${m}("${url(e.route)}"${hasBody(m) ? ', json={"title": "Buy milk"}' : ''})\n    assert res.status_code in (200, 201, 204, 404)`;
    });
    return { file: `tests/test_${base}.py`, lang: 'python', code: tests.join('\n\n\n'), note: 'Uses the Flask / FastAPI test client (a `client` fixture in pytest).' };
  }
  if (fam === 'java') {
    const tests = endpoints.map(e => {
      const m = verb(e);
      const name = `${m}${url(e.route).replace(/\W+(\w)?/g, (_, c: string | undefined) => (c ?? '').toUpperCase())}`;
      return `@Test\nvoid ${name}() throws Exception {\n    mockMvc.perform(${m}("${url(e.route)}")${hasBody(m) ? '\n            .contentType(MediaType.APPLICATION_JSON)\n            .content("{\\"title\\":\\"Buy milk\\"}")' : ''})\n        .andExpect(status().is2xxSuccessful());\n}`;
    });
    return { file: `src/test/java/.../${base}ApiTest.java`, lang: 'java', code: tests.join('\n\n'), note: 'Spring MockMvc, inside a `@WebMvcTest` or `@SpringBootTest @AutoConfigureMockMvc` class.' };
  }
  const runner = deps.has('vitest') ? 'vitest' : deps.has('jest') ? 'jest' : 'node:test';
  const head = [
    ...(runner === 'node:test' ? ["const test = require('node:test');", "const assert = require('node:assert');"] : runner === 'vitest' ? ["import { test, expect } from 'vitest';"] : []),
    "const request = require('supertest');",
    `const app = require('${appFile ? `../${appFile.replace(/\.(m|c)?[jt]sx?$/, '')}` : '../src/app'}'); // must export the app`,
  ].join('\n');
  const check = (codes: string) => (runner === 'node:test' ? `assert.ok([${codes}].includes(res.status));` : `expect([${codes}]).toContain(res.status);`);
  const tests = endpoints.map(e => {
    const m = verb(e);
    const codes = m === 'post' ? '200, 201' : m === 'delete' ? '200, 204, 404' : '200, 404';
    return `test('${e.method.toUpperCase()} ${e.route}', async () => {\n  const res = await request(app).${m}('${url(e.route)}')${hasBody(m) ? ".send({ title: 'Buy milk' })" : ''};\n  ${check(codes)}\n});`;
  });
  return {
    file: `test/${base}.api.test.js`,
    lang: 'js',
    code: `${head}\n\n${tests.join('\n\n')}`,
    note: `Uses \`supertest\` (install once: \`npm install --save-dev supertest\`) with ${runner === 'node:test' ? "Node's built-in test runner (`node --test`)" : runner}. \`${appFile ?? 'the app file'}\` must export the app (\`module.exports = app\`) instead of only calling \`listen()\`.`,
  };
}

// ---- libraries + scripts --------------------------------------------------------------------------------------

const LIBRARIES: Record<string, string> = {
  express: 'the web server framework: receives HTTP requests and sends responses',
  koa: 'a small web server framework', fastify: 'a fast web server framework', 'body-parser': 'reads the body of incoming requests (JSON, forms)',
  cors: 'sets the CORS headers that decide which websites may call the API', helmet: 'adds security-related HTTP headers',
  morgan: 'logs every HTTP request', multer: 'handles file uploads', 'cookie-parser': 'reads cookies from requests', 'express-session': 'keeps users logged in between requests',
  mysql: 'talks to a MySQL database', mysql2: 'talks to a MySQL database', pg: 'talks to a PostgreSQL database', sqlite3: 'talks to a SQLite database file',
  'better-sqlite3': 'talks to a SQLite database file', mongoose: 'talks to a MongoDB database using models', mongodb: 'talks to a MongoDB database',
  sequelize: 'maps database tables to JavaScript objects (ORM)', typeorm: 'maps database tables to classes (ORM)', prisma: 'database toolkit: schema + generated client',
  '@prisma/client': 'the generated Prisma database client', knex: 'builds SQL queries in JavaScript', redis: 'talks to a Redis cache', ioredis: 'talks to a Redis cache',
  dotenv: 'loads settings and secrets from a `.env` file into `process.env`', jsonwebtoken: 'creates and checks login tokens (JWT)', bcrypt: 'hashes passwords safely',
  bcryptjs: 'hashes passwords safely', passport: 'login / authentication strategies', axios: 'makes HTTP requests to other services', 'node-fetch': 'makes HTTP requests',
  zod: 'checks that data has the right shape', joi: 'checks that data has the right shape', 'express-validator': 'checks request data',
  lodash: 'helper functions for arrays, objects and strings', uuid: 'creates unique ids', dayjs: 'works with dates and times', moment: 'works with dates and times',
  nodemailer: 'sends email', stripe: 'takes payments with Stripe', 'socket.io': 'real-time two-way messages between browser and server', ws: 'WebSocket connections',
  react: 'builds the user interface from components', 'react-dom': 'puts React components on the web page', 'react-router-dom': 'page navigation in a React app',
  next: 'React framework with pages and server rendering', vue: 'builds the user interface from components', vite: 'development server and build tool for the front end',
  typescript: 'adds types to JavaScript and checks them', jest: 'runs automated tests', vitest: 'runs automated tests', mocha: 'runs automated tests', chai: 'test assertions',
  supertest: 'sends fake HTTP requests to the app in tests', nodemon: 'restarts the server automatically when files change', eslint: 'finds style problems and likely bugs',
  prettier: 'formats code automatically', tailwindcss: 'utility CSS classes for styling', winston: 'logging', pino: 'logging',
  flask: 'Python web framework', django: 'Python web framework with database and admin', fastapi: 'Python web framework for APIs', requests: 'makes HTTP requests (Python)',
  sqlalchemy: 'Python database toolkit / ORM', pytest: 'runs automated tests (Python)', numpy: 'fast number arrays (Python)', pandas: 'tables of data (Python)',
};
const NODE_BUILTINS = new Set(['fs', 'path', 'http', 'https', 'os', 'crypto', 'url', 'util', 'events', 'stream', 'child_process', 'net', 'zlib', 'assert', 'buffer', 'querystring', 'readline', 'worker_threads', 'cluster', 'dns', 'timers', 'process', 'node:test']);

/** "express — the web server framework: …" for a package name (or a Node built-in). */
export function describeLibrary(name: string): string {
  const bare = name.replace(/^node:/, '');
  if (NODE_BUILTINS.has(bare) || NODE_BUILTINS.has(name)) return 'built into Node.js';
  return LIBRARIES[name] ?? LIBRARIES[name.split('/')[0]] ?? 'an outside library (see its documentation)';
}

/** The package an import refers to: "express", "@prisma/client", "lodash/merge" → "lodash". */
export function packageOf(spec: string): string | null {
  if (/^[./]/.test(spec) || /^@\//.test(spec) || /^~\//.test(spec)) return null;
  const parts = spec.replace(/^node:/, 'node:').split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

export function describeScript(name: string, cmd: string): string {
  if (name === 'start') return `starts the app (\`${cmd}\`)`;
  if (name === 'dev') return `starts the app for development, usually restarting on every change (\`${cmd}\`)`;
  if (name === 'build') return `builds the app for release (\`${cmd}\`)`;
  if (/^test/.test(name)) return `runs the automated tests (\`${cmd}\`)`;
  if (/lint/.test(name)) return `checks the code style (\`${cmd}\`)`;
  if (/format|prettier/.test(name)) return `formats the code (\`${cmd}\`)`;
  if (/^start:|^serve/.test(name)) return `starts a variant of the app (\`${cmd}\`)`;
  return `runs \`${cmd}\``;
}

// ---- glossary -------------------------------------------------------------------------------------------------

const GLOSSARY: [RegExp, string, string][] = [
  [/entry point/i, 'Entry point', 'the file where the program starts running.'],
  [/\bimports?\b|\buses\b/i, 'Import', 'when one file uses code from another file or library.'],
  [/\bexports?\b/i, 'Export', 'what a file offers to other files (functions, values).'],
  [/\bfunction/i, 'Function', 'a named block of code that does one job; it can take inputs (parameters) and give back a result.'],
  [/endpoint|route/i, 'Endpoint / route', 'one address of the API, like `GET /todos`, that the server answers.'],
  [/\b(GET|POST|PUT|PATCH|DELETE)\b/, 'HTTP method', 'the kind of request: GET reads, POST creates, PUT/PATCH change, DELETE removes.'],
  [/\bAPI\b/, 'API', 'the set of addresses other programs (like a website) call to use this program.'],
  [/middleware/i, 'Middleware', 'code that runs on every request before the real handler (for example to log or check logins).'],
  [/\bSQL\b/, 'SQL', 'the language used to ask a database for data or change it.'],
  [/database/i, 'Database', 'the program that stores the app\'s data permanently.'],
  [/injection/i, 'Injection', 'an attack where a user\'s input is treated as a command.'],
  [/CORS/, 'CORS', 'the browser rule that decides which websites may call an API.'],
  [/XSS/, 'XSS (cross-site scripting)', 'an attack where a user\'s text runs as a script in other people\'s browsers.'],
  [/environment variable|\.env\b|process\.env/i, 'Environment variable / .env', 'a setting given to the program from outside the code — the safe place for passwords and keys.'],
  [/\bhash/i, 'Hash', 'a one-way "fingerprint" of some text; used to store passwords without storing the password itself.'],
  [/\btests?\b/i, 'Test', 'a small program that runs your code with known inputs and checks the result automatically.'],
  [/\bJSON\b/, 'JSON', 'a simple text format for data, like `{ "title": "Buy milk" }`.'],
  [/\brequest\b/i, 'Request / response', 'a request is what the browser or app sends to the server; the response is what comes back.'],
  [/status code|\b(200|201|204|400|404|500)\b/, 'Status code', 'the number in a response that says how it went: 200 OK, 201 created, 400 bad input, 404 not found, 500 server error.'],
  [/\bgit\b|\.gitignore/i, 'git / .gitignore', 'git keeps the history of your code; `.gitignore` lists files git must never save.'],
  [/library|package|npm/i, 'Library / package', 'code written by others that this project installs and uses.'],
];

export function glossaryFor(text: string): string {
  const rows = GLOSSARY.filter(([re]) => re.test(text));
  return rows.length ? rows.map(([, term, meaning]) => `- **${term}** — ${meaning}`).join('\n') : '';
}
