// Phase 13 (CodeRoof Pro) — whole-codebase commands, on a copy of the demo project (which has planted issues).
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findTestGaps, renderSecurity, reviewCodebase, securityCheck } from '../../src/core/codebase/checks';
import { buildCodebaseGuide, exportCodebaseGuide } from '../../src/core/codebase/guide';
import { buildMap, writeMap } from '../../src/core/codebase/map';
import { extractExports, extractImports, scanProject } from '../../src/core/codebase/scan';
import { absorbSummaries, fileStatus, parseSummaries, pendingFiles, readSummaries, renderUnderstand, setFileVerdict } from '../../src/core/codebase/summaries';
import { toDashboardTurn } from '../../src/core/dashboard';
import { buildReportModel } from '../../src/core/reports/model';
import { codeCommandKind, isCoderoofCommand } from '../../src/core/transcript';
import { Turn, TurnStatus } from '../../src/core/types';

const DEMO = path.join(__dirname, '../../demo/todo-api');
let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-cb-'));
  fs.cpSync(DEMO, root, { recursive: true });
  fs.writeFileSync(path.join(root, '.env'), 'DB_PASSWORD=super-secret-value-999\n');            // never read
  fs.mkdirSync(path.join(root, 'node_modules', 'express'), { recursive: true });
  fs.writeFileSync(path.join(root, 'node_modules', 'express', 'index.js'), 'module.exports = 1;');  // skipped
  fs.writeFileSync(path.join(root, 'src', 'logo.js'), Buffer.from([0x89, 0x50, 0x00, 0x01]));        // binary
  fs.writeFileSync(path.join(root, 'src', 'big.js'), '// x\n'.repeat(60_000));                       // > 200 KB
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function cbTurn(id: string, answer: string, status: TurnStatus = 'OPEN', at = new Date()): Turn {
  const ts = at.toISOString();
  return {
    id, sessionId: 'c', stepIndex: 1, answerStepIndex: 2, timestamp: ts, prompt: '/codebase-understand', answer, model: 'm',
    inputTokens: 0, outputTokens: 0, toolCalls: 0, status, source: 'rules', confidence: null, reason: null, topic: null,
    supersededById: null, supersedeSuggestion: null, note: null, capturedAt: ts, updatedAt: ts, kind: 'codebase-understand', files: [],
  };
}
const summariesFor = (files: string[]) => files.map(f => `### ${f}\nSummary of ${f}.\n`).join('\n');

describe('scan', () => {
  it('indexes code files, never secrets / vendor / binaries / > 200 KB, and resolves imports', async () => {
    const idx = await scanProject(root);
    const paths = idx.files.map(f => f.path);
    expect(paths).toEqual(expect.arrayContaining(['src/app.js', 'src/server.js', 'src/db.js', 'src/routes/todos.js', 'test/format.test.js']));
    expect(paths.some(p => p.includes('node_modules') || p === '.env' || p.endsWith('logo.js') || p.endsWith('big.js'))).toBe(false);
    expect(idx.skipped).toMatchObject({ secret: 1, binary: 1, tooBig: 1 });
    expect(fs.readFileSync(path.join(root, '.coderoof/codebase/index.json'), 'utf8')).not.toContain('super-secret');
    const todos = idx.files.find(f => f.path === 'src/routes/todos.js')!;
    expect(todos.uses.sort()).toEqual(['src/db.js', 'src/utils/format.js']);
    expect(idx.files.find(f => f.path === 'src/config.js')!.exports).toEqual(['port', 'db']);
    expect(idx.files.find(f => f.path === 'test/format.test.js')!.test).toBe(true);
  });

  it('second scan reuses the cache; only edited files count as changed', async () => {
    const first = await scanProject(root);
    expect(first.changed.length).toBe(first.files.length);
    expect((await scanProject(root)).changed).toEqual([]);
    fs.appendFileSync(path.join(root, 'src/db.js'), '\n// edited\n');
    const third = await scanProject(root);
    expect(third.changed).toEqual(['src/db.js']);
    fs.rmSync(path.join(root, 'src/server.js'));
    expect((await scanProject(root)).removed).toEqual(['src/server.js']);
  });

  it('can be stopped and reports progress', async () => {
    const seen: number[] = [];
    let calls = 0;
    const idx = await scanProject(root, { onProgress: d => seen.push(d), shouldStop: () => ++calls > 0 });
    expect(idx.files.length).toBe(0);
    expect(seen[0]).toBe(0);
  });

  it('imports and exports for other languages', () => {
    expect(extractImports('a.py', 'from .models import User\nimport os\n')).toEqual(['.models', 'os']);
    expect(extractImports('A.java', 'import com.shop.Order;\nimport static java.lang.Math.max;')).toEqual(['com.shop.Order', 'java.lang.Math.max']);
    expect(extractImports('main.go', 'import (\n  "fmt"\n  "shop/db"\n)')).toEqual(['fmt', 'shop/db']);
    expect(extractExports('a.ts', 'export async function load() {}\nexport class Store {}\nexport const X = 1;')).toEqual(['load', 'Store', 'X']);
    expect(extractExports('a.py', 'def run():\n  def inner(): pass\nclass Shop:\n  pass\ndef _private(): pass')).toEqual(['run', 'Shop']);
  });
});

describe('map', () => {
  it('finds entry points, most-used files and writes codebase-map.md', async () => {
    const idx = await scanProject(root);
    const m = buildMap(root, idx);
    expect(m.entryPoints.map(e => e.path)).toEqual(expect.arrayContaining(['src/app.js', 'src/server.js']));
    expect(m.mostUsed[0].by.length).toBeGreaterThanOrEqual(2);
    const md = fs.readFileSync(writeMap(root, idx, m), 'utf8');
    expect(md).toContain('### Who uses whom');
    expect(md).toContain('`src/server.js` → `src/config.js`, `src/middleware/cors.js`, `src/routes/todos.js`');
  });
});

describe('checks (0 AI)', () => {
  it('security finds the planted secret, SQL injection and open CORS — values never shown', async () => {
    const idx = await scanProject(root);
    const r = securityCheck(root, idx);
    expect(r.issues.map(i => `${i.severity} ${i.rule} ${i.file}:${i.line}`)).toEqual([
      'High secret src/config.js:3', 'High sql-injection src/db.js:14', 'Medium open-cors src/middleware/cors.js:4',
    ]);
    const out = renderSecurity(r);
    expect(out).not.toContain('Tod0Demo');
    expect(out).toContain('`/codebase-security audit`'); // npm audit only on request
    expect(r.audit).toBeNull();
  });

  it('security rules: safe code stays quiet', async () => {
    fs.writeFileSync(path.join(root, 'src', 'safe.js'), [
      "const key = process.env.API_KEY;",
      "db.query('SELECT * FROM t WHERE id = ?', [id]);",
      "app.use(cors({ origin: 'https://shop.example' }));",
      "el.textContent = name;",
    ].join('\n'));
    fs.writeFileSync(path.join(root, 'src', 'bad.js'), [
      'const q = `SELECT * FROM users WHERE name = \'${name}\'`;',
      'exec(`rm -rf ${dir}`);',
      'eval(userInput);',
      "el.innerHTML = html;",
      "https.request({ rejectUnauthorized: false });",
      "crypto.createHash('md5').update(pw);",
    ].join('\n'));
    const r = securityCheck(root, await scanProject(root));
    expect(r.issues.filter(i => i.file === 'src/safe.js')).toEqual([]);
    expect(r.issues.filter(i => i.file === 'src/bad.js').map(i => i.rule)).toEqual(['sql-injection', 'shell-injection', 'eval', 'xss', 'tls-off', 'weak-hash']);
  });

  it('test gaps: endpoints no test calls, files without tests', async () => {
    const g = findTestGaps(root, await scanProject(root));
    expect(g.testFiles).toEqual(['test/format.test.js']);
    expect(g.endpoints.map(e => `${e.method} ${e.route}`)).toEqual(['GET /todos', 'POST /todos', 'PATCH /todos/:id', 'GET /todos/:id', 'POST /todos', 'DELETE /todos/:id']);
    expect(g.endpoints.every(e => !e.tested)).toBe(true);
    expect(g.untestedFiles.map(f => f.file)).not.toContain('src/utils/format.js'); // the test imports it
    expect(g.untestedFiles.map(f => f.file)).toContain('src/db.js');
  });

  it('review ranks the file with the secret first', async () => {
    const s = reviewCodebase(root, await scanProject(root));
    expect(s[0].file).toBe('src/config.js');
  });
});

describe('file summaries from /codebase-understand answers', () => {
  it('reads "### path" sections', () => {
    expect(parseSummaries('**Files:** a\n\n## How it fits\nintro\n\n### `src/a.js` — the server\nDoes A.\n\n### src/b.js\nDoes B.\n## Next\nx')).toEqual([
      { path: 'src/a.js', text: 'Does A.' }, { path: 'src/b.js', text: 'Does B.' },
    ]);
  });

  it('a second run only asks for new, changed or disagreed files', async () => {
    let idx = await scanProject(root);
    const all = idx.files.filter(f => !f.test).map(f => f.path);
    expect(renderUnderstand(root, idx, [])).toContain(`0 of ${all.length} files up to date`);
    const t = cbTurn('c:1', summariesFor(all), 'OPEN', new Date(Date.now() + 1000));
    expect(renderUnderstand(root, idx, [t])).toContain('nothing to analyse');
    expect(Object.keys(readSummaries(root).files)).toHaveLength(all.length);

    // Edit one file → only that one is asked for again.
    fs.appendFileSync(path.join(root, 'src/db.js'), '\n// edited\n');
    const future = new Date(Date.now() + 10 * 60_000);
    fs.utimesSync(path.join(root, 'src/db.js'), future, future);
    idx = await scanProject(root);
    const map = buildMap(root, idx);
    expect(pendingFiles(idx, absorbSummaries(root, [t], idx), [t], map).map(f => f.path)).toEqual(['src/db.js']);

    // Disagree with the summaries → all asked for again.
    const disagreed = { ...t, status: 'DISAGREED' as const };
    expect(pendingFiles(idx, readSummaries(root), [disagreed], map)).toHaveLength(all.length);
  });

  it('per-file ✓/✗: only files the answer summarised; a file\'s own verdict wins over the answer', async () => {
    const idx = await scanProject(root);
    const files = idx.files.filter(f => !f.test).map(f => f.path);
    const t = cbTurn('c:1', summariesFor(files), 'AGREED', new Date(Date.now() + 1000));
    expect(setFileVerdict(t, 'src/nope.js', 'DISAGREED')).toBe(false);
    expect(setFileVerdict({ ...t, kind: 'codeunderstand' }, 'src/db.js', 'DISAGREED')).toBe(false);
    expect(setFileVerdict(t, 'src/db.js', 'DISAGREED')).toBe(true);
    expect(fileStatus(t, 'src/db.js')).toBe('DISAGREED');
    expect(fileStatus(t, 'src/app.js')).toBe('AGREED');
    const map = buildMap(root, idx);
    expect(pendingFiles(idx, absorbSummaries(root, [t], idx), [t], map).map(f => f.path)).toEqual(['src/db.js']);
    const g = buildCodebaseGuide(root, idx, [t]);
    expect(g.rejectedTitles).toEqual(['src/db.js']);
    expect(g.itemCount).toBe(files.length - 1);

    // Disagree with the whole answer but keep one file → only that file stays in the guide.
    const t2 = { ...t, status: 'DISAGREED' as const, fileVerdicts: null };
    setFileVerdict(t2, 'src/app.js', 'AGREED');
    const g2 = buildCodebaseGuide(root, idx, [t2]);
    expect(g2.itemCount).toBe(1);
    expect(g2.agreedCount).toBe(1);

    // Clearing → follows the answer again; the dashboard gets each file with its verdict.
    setFileVerdict(t, 'src/db.js', null);
    expect(t.fileVerdicts).toBeNull();
    setFileVerdict(t, 'src/config.js', 'DISAGREED');
    expect(toDashboardTurn(t).fileSummaries).toContainEqual({ path: 'src/config.js', verdict: 'DISAGREED' });
    expect(toDashboardTurn(t).fileSummaries).toContainEqual({ path: 'src/app.js', verdict: null });
    expect(toDashboardTurn(cbTurn('x', 'y')).fileSummaries).toEqual([]);
  });

  it('batches of 8 for big projects', async () => {
    fs.mkdirSync(path.join(root, 'src', 'many'));
    for (let i = 0; i < 30; i++) fs.writeFileSync(path.join(root, 'src', 'many', `m${i}.js`), `module.exports = { f${i}() { return ${i}; } };\n`);
    const out = renderUnderstand(root, await scanProject(root), []);
    expect(out.match(/^\| `/gm)).toHaveLength(8);
    expect(out).toContain('this batch: 8.');
    expect(out).toMatch(/#### L1 · .*\n```js\n1 \| module\.exports/);
    expect(out).toContain('more file(s) after this batch');
  });
});

describe('Codebase Guide + where codebase answers go', () => {
  it('guide: map + summaries with status (disagreed left out) + findings; PDF/Word/MD', async () => {
    const idx = await scanProject(root);
    const files = idx.files.filter(f => !f.test).map(f => f.path);
    const later = new Date(Date.now() + 1000);
    const turns = [cbTurn('c:1', summariesFor(files.slice(0, 3)), 'AGREED', later), cbTurn('c:2', summariesFor(files.slice(3, 5)), 'DISAGREED', later)];
    const g = buildCodebaseGuide(root, idx, turns);
    expect(g.title).toContain('Pro');
    expect(g.itemCount).toBe(3);
    expect(g.agreedCount).toBe(3);
    expect(g.rejectedTitles).toEqual(files.slice(3, 5));
    expect(g.sections.map(x => x.topic)).toEqual([
      'Start here', 'Files in src', 'Files in src/middleware', 'Files in src/routes', 'Files in src/utils',
      'Problems explained — Security', 'Problems explained — Code health', 'Test gaps', 'Words to know',
    ]);
    expect(g.sections[0].items.map(i => i.prompt)).toEqual(['What this project is', 'How to read this guide', 'How the parts connect', 'Folders']);
    // Every program file has a page — explained ones with their status, the rest with facts only.
    const pages = g.sections.filter(x => x.topic.startsWith('Files in')).flatMap(x => x.items);
    expect(pages.map(p => p.prompt).sort()).toEqual([...files].sort());
    const db = pages.find(p => p.prompt === 'src/db.js')!;
    expect(db.answer).toContain('#### Functions in this file');
    expect(db.answer).toMatch(/`findTodo` — lines \d+–\d+/);
    expect(db.answer).toContain('High · line 14');
    // Each security problem explained with a fix; the SQL line is shown, the password never.
    const sec = g.sections.find(x => x.topic === 'Problems explained — Security')!;
    const sql = sec.items.find(i => i.prompt.includes('src/db.js:14'))!;
    expect(sql.answer).toContain('**Why it matters:**');
    expect(sql.answer).toContain('db.query("SELECT * FROM todos WHERE id = ?", [id]);');
    const pw = sec.items.find(i => i.prompt.includes('src/config.js:3'))!;
    expect(pw.answer).not.toContain('Tod0Demo');
    expect(JSON.stringify(g)).not.toContain('Tod0Demo');
    // Test gaps come with example tests.
    const tg = g.sections.find(x => x.topic === 'Test gaps')!;
    // One example test file per app: routes in src/routes/todos.js are served by src/server.js.
    expect(tg.items.map(i => i.prompt)).toEqual(['Test gaps — overview', 'Example tests for src/app.js (3 endpoints)', 'Example tests for src/server.js (3 endpoints)']);
    expect(tg.items[2].answer).toContain("require('../src/server')");
    expect(tg.items[2].answer.match(/require\('supertest'\)/g)).toHaveLength(1);
    // No repetition: "no test" is not a problem on the file page or in Code health; fact pages have no date line.
    expect(db.answer).not.toContain('no test file found');
    expect(g.sections.find(x => x.topic === 'Problems explained — Code health')!.items.map(i => i.prompt)).toEqual(['Code health — overview']);
    expect(db.hideMeta).toBeFalsy();
    expect(pages.find(p => p.prompt === files.at(-1))!.hideMeta).toBe(true); // no explanation → facts only, no date line
    expect(g.sections[0].items[3].answer).toMatch(/^```text[\s\S]*```$/);
    expect(g.sections.at(-1)!.items[0].answer).toContain('**SQL**');
    for (const fmt of ['pdf', 'docx', 'md'] as const) {
      const r = await exportCodebaseGuide(root, turns, fmt);
      expect(fs.statSync(r.file).size).toBeGreaterThan(500);
      expect(r).toMatchObject({ summarised: 3, high: 2 });
    }
    expect(fs.readFileSync(path.join(root, 'coderoof-reports/CodeRoof-Codebase-Guide.md'), 'utf8')).not.toContain('Tod0Demo');
  }, 60_000);

  it('chat commands: recorded with their kind; report commands filtered; kept out of the other reports', () => {
    expect(codeCommandKind('/codebase-understand')).toBe('codebase-understand');
    expect(codeCommandKind('/codebase-helper')).toBe('codebase-understand');
    expect(codeCommandKind('/codebase_security')).toBe('codebase-security');
    expect(isCoderoofCommand('/codebase-report-pdf')).toBe(true);
    expect(isCoderoofCommand('/codebase-report-word')).toBe(true);
    const t = cbTurn('c:1', '### src/app.js\nx', 'AGREED');
    expect(buildReportModel([t], 'p').itemCount).toBe(0);
    expect(buildReportModel([t], 'p', new Date(), 'code').itemCount).toBe(0);
  });
});
