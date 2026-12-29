// Phase 13 (Pro) — the "Codebase Guide" (PDF / Word / Markdown), 0 AI tokens to build.
// Written for someone who has never seen the project:
//   Start here (what the project is, how to run it, the libraries, a reading order, how the parts connect)
//   → every file: the AI's plain-language explanation (from /codebase-understand, with its status) + facts computed
//     on this PC (role, functions with lines, connections, libraries, endpoints, problems, tests)
//   → every problem explained: what it means, why it matters, how to fix it (before → after)
//   → test gaps with example tests → words to know.

import * as fs from 'fs';
import * as path from 'path';
import { renderModel, ReportFormat } from '../reports/export';
import { ReportItem, ReportModel, ReportSection, safeText } from '../reports/model';
import { Turn } from '../types';
import { FileScore, findTestGaps, reviewCodebase, securityCheck, SecurityResult, TestGaps } from './checks';
import {
  describeLibrary, describeScript, endpointTestFile, explainHealthFinding, explainSecurityIssue, glossaryFor, packageOf, SECURITY_HELP, securityTitle,
} from './explain';
import { buildMap, CodebaseMap, renderMap } from './map';
import { CodebaseIndex, IndexedFile, readProjectFile, scanProject } from './scan';
import { readSeen, weave } from '../explain';
import { absorbSummaries, fileStatus, summaryState } from './summaries';

/** Files that get their own detailed page (summarised files always do). */
const MAX_FILE_PAGES = 250;
const MAX_SECURITY_ITEMS = 25;
const MAX_ENDPOINT_EXAMPLES = 8;

interface PackageInfo { name: string | null; description: string | null; scripts: [string, string][]; deps: string[]; devDeps: string[] }

function readPackage(root: string): PackageInfo {
  const out: PackageInfo = { name: null, description: null, scripts: [], deps: [], devDeps: [] };
  try {
    const p = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    out.name = typeof p.name === 'string' ? p.name : null;
    out.description = typeof p.description === 'string' ? p.description : null;
    out.scripts = Object.entries(p.scripts ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string');
    out.deps = Object.keys(p.dependencies ?? {});
    out.devDeps = Object.keys(p.devDependencies ?? {});
  } catch { /* not a Node project */ }
  try {
    const req = fs.readFileSync(path.join(root, 'requirements.txt'), 'utf8');
    out.deps.push(...req.split(/\r?\n/).map(l => l.trim().split(/[=<>~!\[;\s]/)[0]).filter(n => n && !n.startsWith('#')));
  } catch { /* not a Python project */ }
  return out;
}

/** First real paragraph of the README (no headings, badges or code). */
function readmeIntro(root: string): string | null {
  for (const n of ['README.md', 'readme.md', 'README.txt', 'README']) {
    let src: string;
    try { src = fs.readFileSync(path.join(root, n), 'utf8'); } catch { continue; }
    const paras = src.replace(/```[\s\S]*?```/g, '').split(/\r?\n\s*\r?\n/).map(p => p.trim())
      .filter(p => p && !p.startsWith('#') && !p.startsWith('![') && !p.startsWith('[!') && !p.startsWith('<') && !/^[-*|]/.test(p));
    if (paras[0]) return paras[0].replace(/\s+/g, ' ').slice(0, 700);
  }
  return null;
}

const code = (s: string) => `\`${s}\``;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function startHere(root: string, index: CodebaseIndex, map: CodebaseMap, pkg: PackageInfo): ReportItem[] {
  const at = index.generatedAt;
  const item = (prompt: string, answer: string): ReportItem => ({ prompt, answer, timestamp: at, model: null, note: null, hideMeta: true });
  const sources = index.files.filter(f => !f.test);

  // 1. What this project is
  const what: string[] = [];
  const intro = readmeIntro(root);
  if (pkg.description) what.push(`**In one sentence:** ${safeText(pkg.description)}`, '');
  if (intro && intro !== pkg.description) what.push(`**From the README:** ${safeText(intro)}`, '');
  what.push(`**Size:** ${plural(map.files, 'code file')} with ${map.lines.toLocaleString('en')} lines in total — ${plural(sources.length, 'program file')} and ${plural(index.files.length - sources.length, 'test file')}. ` +
    `Languages: ${map.languages.map(([l, n]) => `${l} (${n})`).join(', ') || '–'}.`, '');
  if (map.entryPoints.length) what.push(`**Where it starts:** ${map.entryPoints.map(e => `${code(e.path)} (${e.why})`).join(', ')}.`, '');
  if (pkg.scripts.length) {
    what.push('**How to run it** — type these in a terminal in the project folder (run `npm install` once first):', '');
    for (const [n, c] of pkg.scripts) what.push(`- ${code(n === 'start' || n === 'test' ? `npm ${n}` : `npm run ${n}`)} — ${describeScript(n, c)}`);
    what.push('');
  }
  if (pkg.deps.length || pkg.devDeps.length) {
    what.push('**Libraries it is built on** (code by others that the project installs):', '');
    for (const d of pkg.deps.slice(0, 30)) what.push(`- ${code(d)} — ${describeLibrary(d)}`);
    if (pkg.devDeps.length) what.push(`- Only needed while developing: ${pkg.devDeps.slice(0, 20).map(d => `${code(d)} (${describeLibrary(d)})`).join(', ')}`);
    what.push('');
  }
  what.push(`**Not read by CodeRoof:** ${plural(index.skipped.secret, 'secret file')} (like \`.env\` — never opened), ${index.skipped.binary} binary and ${index.skipped.tooBig} very large file(s).`);

  // 2. Reading order
  const order: string[] = [];
  const seen = new Set<string>();
  const add = (p: string, why: string) => { if (!seen.has(p) && sources.some(f => f.path === p)) { seen.add(p); order.push(`${order.length + 1}. ${code(p)} — ${why}`); } };
  for (const e of map.entryPoints) add(e.path, `**start here**: the program begins in this file (${e.why}).`);
  for (const u of map.mostUsed) add(u.path, u.by.length >= 2
    ? `used by ${plural(u.by.length, 'other file')} — many parts depend on it, so knowing it explains a lot.`
    : `used by ${code(u.by[0])} — read it together with that file.`);
  for (const f of [...sources].sort((a, b) => b.lines - a.lines)) if (order.length < 12) add(f.path, `${f.lines} lines.`);
  const howToRead = [
    'This guide explains the project file by file, in plain words.',
    '',
    '- **Start here** (this part): what the project is, how to run it, and in which order to read the files.',
    '- **One page per file**, grouped by folder: first the explanation written by your IDE\'s AI (with its status — Agreed, Open or To decide), then facts CodeRoof measured on this PC: what the file is for, its functions with line numbers, what it uses and who uses it, its API endpoints, problems and tests.',
    '- **Problems explained**: every security and code-health problem in plain words — what it means, why it matters, and how to fix it with a before → after example.',
    '- **Test gaps**: which parts no test checks, with example tests you can copy.',
    '- **Words to know** at the end explains the technical words used.',
    '',
    '**Suggested reading order:**',
    '',
    ...(order.length ? order : ['1. Any file — this project has no clear starting point.']),
  ];

  // 3. How the parts connect — a tree from each starting file
  const usesOf = new Map(index.files.map(f => [f.path, f.uses]));
  const tree = (p: string, prefix: string, depth: number, path_: Set<string>, out: string[]) => {
    const kids = usesOf.get(p) ?? [];
    kids.forEach((k, i) => {
      const last = i === kids.length - 1;
      const loop = path_.has(k);
      out.push(`${prefix}${last ? '└─ ' : '├─ '}${k}${loop ? '  (loops back)' : ''}`);
      if (!loop && depth < 5) tree(k, prefix + (last ? '   ' : '│  '), depth + 1, new Set([...path_, k]), out);
    });
  };
  const roots = map.entryPoints.length ? map.entryPoints.map(e => e.path) : sources.filter(f => !(map.importedBy.get(f.path) ?? []).length).map(f => f.path).slice(0, 5);
  const trees: string[] = [];
  for (const r of roots.slice(0, 6)) {
    const lines = [r];
    tree(r, '', 1, new Set([r]), lines);
    trees.push('```text', ...lines.slice(0, 60), '```', '');
  }
  const connect = [
    'Each tree starts at a file where the program begins and shows which project files it uses, and what those use in turn. ' +
      'Reading a tree from top to bottom follows the path a request or command takes through the code.',
    '',
    ...trees,
    ...(trees.length ? [] : ['No file in this project uses another project file.']),
  ];

  return [
    item('What this project is', what.join('\n')),
    item('How to read this guide', howToRead.join('\n')),
    item('How the parts connect', connect.join('\n')),
    item('Folders', (renderMap(map, index).match(/### Folders\n(```text[\s\S]*?```)/)?.[1] ?? '').trim()),
  ];
}

/** The facts part of one file's page. */
function fileFacts(f: IndexedFile, map: CodebaseMap, score: FileScore | undefined, sec: SecurityResult, gaps: TestGaps): string {
  const out: string[] = ['#### At a glance', ''];
  const entry = map.entryPoints.find(e => e.path === f.path);
  const by = map.importedBy.get(f.path) ?? [];
  const role = entry ? `**starting point** of the program (${entry.why})`
    : by.length >= 2 ? `shared building block — ${plural(by.length, 'other file')} use it`
    : by.length === 1 ? `helper for ${code(by[0])}`
    : 'stand-alone file — no other project file uses it (it may be started directly, loaded by a tool, or unused)';
  out.push(`- **Role:** ${role}.`);
  out.push(`- **Size:** ${f.lines} lines of ${f.language}.`);
  out.push(`- **Uses these project files:** ${f.uses.length ? f.uses.map(code).join(', ') : 'none'}.`);
  out.push(`- **Used by:** ${by.length ? by.map(code).join(', ') : 'no other project file'}.`);
  const libs = [...new Set(f.imports.map(packageOf).filter((x): x is string => !!x))];
  if (libs.length) out.push(`- **Libraries:** ${libs.map(l => `${code(l)} (${describeLibrary(l)})`).join('; ')}.`);
  const test = score?.facts.test;
  out.push(`- **Test:** ${test ? `checked by ${code(test)}` : 'no test checks this file yet'}.`);

  const fns = score?.facts.functions ?? [];
  if (fns.length) {
    out.push('', '#### Functions in this file', '');
    for (const fn of fns.slice(0, 40)) {
      out.push(`- ${code(fn.name)} — lines ${fn.start}–${fn.end} (${plural(fn.lines, 'line')})${f.exports.includes(fn.name) ? ' · shared with other files (exported)' : ''}`);
    }
    if (fns.length > 40) out.push(`- … ${fns.length - 40} more`);
  } else if (f.exports.length) {
    out.push('', '#### What it offers other files', '', f.exports.map(code).join(', '));
  }

  const eps = gaps.endpoints.filter(e => e.file === f.path);
  if (eps.length) {
    out.push('', '#### API endpoints in this file', '');
    for (const e of eps) out.push(`- ${code(`${e.method.toUpperCase()} ${e.route}`)} (line ${e.line}) — ${e.tested ? 'a test calls it' : 'no test calls it yet'}`);
  }

  const issues = sec.issues.filter(i => i.file === f.path);
  const health = (score?.findings ?? []).filter(x => !/secret|no test file/i.test(x.text));
  if (issues.length || health.length) {
    out.push('', '#### Problems found here', '');
    for (const i of issues) out.push(`- **${i.severity} · line ${i.line} — ${securityTitle(i)}.** ${SECURITY_HELP[i.rule]?.risk.split('. ')[0] ?? ''}. Full explanation and fix: *Problems explained → Security*.`);
    for (const h of health) {
      const e = explainHealthFinding(h.text);
      out.push(`- **${h.text}.** ${e.what}${e.fix ? ` Fix: ${e.fix}` : ''}`);
    }
  } else {
    out.push('', '#### Problems found here', '', '- None found by the local checks.');
  }
  return out.join('\n');
}

const NO_SUMMARY = '_No plain-language explanation for this file yet. Type `/codebase-understand` in the chat — your IDE\'s AI writes one and it appears here. The facts below are already complete._';

export function buildCodebaseGuide(root: string, index: CodebaseIndex, turns: readonly Turn[], now = new Date()): ReportModel {
  return buildGuide(root, index, turns, now).model;
}

function buildGuide(root: string, index: CodebaseIndex, turns: readonly Turn[], now: Date): { model: ReportModel; high: number } {
  const map = buildMap(root, index);
  const cache = absorbSummaries(root, turns, index);
  const byId = new Map(turns.map(t => [t.id, t]));
  const pkg = readPackage(root);
  const sec = securityCheck(root, index);
  const scores = reviewCodebase(root, index);
  const scoreOf = new Map(scores.map(s => [s.file, s]));
  const gaps = findTestGaps(root, index);
  const counts = { AGREED: 0, DISAGREED: 0, OPEN: 0, NEEDS_REVIEW: 0, SUPERSEDED: 0, total: 0 };
  const groups = new Map<string, ReportItem[]>();
  const rejected: string[] = [];
  const missing: string[] = [];
  let agreed = 0;
  let summarised = 0;
  let pages = 0;
  const notShown: string[] = [];

  const sources = index.files.filter(x => !x.test);
  for (const f of sources) {
    const e = cache.files[f.path];
    const t = e ? byId.get(e.turnId) : undefined;
    const st = summaryState(f, cache, byId);
    let item: ReportItem;
    const facts = () => fileFacts(f, map, scoreOf.get(f.path), sec, gaps);
    if (e && t) {
      const status = fileStatus(t, f.path);
      counts[status]++; counts.total++;
      if (st === 'disagreed') {
        rejected.push(f.path);
        if (pages >= MAX_FILE_PAGES) { notShown.push(f.path); continue; }
        item = { prompt: f.path, answer: `_You disagreed with the AI's explanation of this file, so it is left out. Run \`/codebase-understand\` for a new one._\n\n${facts()}`, timestamp: index.generatedAt, model: null, note: null, files: [f.path], hideMeta: true };
      } else {
        if (status === 'AGREED') agreed++;
        summarised++;
        item = {
          prompt: f.path, answer: `${safeText(st === 'current' ? weave(e.summary, readSeen(root, [f.path]), false) : e.summary)}\n\n${facts()}`, timestamp: e.at, model: t.model, note: t.note, status,
          files: [f.path], changedFiles: st === 'changed' ? [f.path] : [], deletedFiles: [],
        };
      }
    } else {
      missing.push(f.path);
      if (pages >= MAX_FILE_PAGES) { notShown.push(f.path); continue; }
      item = { prompt: f.path, answer: `${NO_SUMMARY}\n\n${facts()}`, timestamp: index.generatedAt, model: null, note: null, files: [f.path], hideMeta: true };
    }
    pages++;
    const folder = path.posix.dirname(f.path).split('/').slice(0, 2).join('/');
    const key = folder === '.' ? 'Top level' : folder;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  const at = index.generatedAt;
  const it = (prompt: string, answer: string): ReportItem => ({ prompt, answer, timestamp: at, model: null, note: null, hideMeta: true });

  // Security — one explained item per problem
  const secItems: ReportItem[] = sec.issues.slice(0, MAX_SECURITY_ITEMS).map(i => {
    const src = i.line ? readProjectFile(root, i.file) : null;
    const line = src ? src.split(/\r?\n/)[i.line - 1] ?? null : null;
    return it(`${i.severity}: ${securityTitle(i)} — ${i.file}${i.line ? `:${i.line}` : ''}`, explainSecurityIssue(i, line));
  });
  const n = (s: string) => sec.issues.filter(i => i.severity === s).length;
  const secOverview = it('Security — overview', [
    sec.issues.length
      ? `The local checks found **${plural(sec.issues.length, 'possible problem')}**: ${n('High')} high, ${n('Medium')} medium, ${n('Low')} low. Each one is explained below — what it means, why it matters, and how to fix it.`
      : '**No security problems found by the local checks.**',
    '',
    `**What was checked** (in all ${plural(sec.scanned, 'file')}, on this PC, 0 AI): passwords and keys written in the code, database queries built from user input (SQL injection), system commands built from variables, \`eval\`, CORS open to every website, HTML inserted without cleaning (XSS), certificate checks switched off, weak password hashes, and \`.env\` files saved in git.`,
    '',
    '_These are pattern checks: they find the most common mistakes, not every possible one. Secret values are never read into this guide._',
    ...(sec.issues.length > MAX_SECURITY_ITEMS ? ['', `Only the first ${MAX_SECURITY_ITEMS} are explained here; ${sec.issues.length - MAX_SECURITY_ITEMS} more are listed by \`/codebase-security\`.`] : []),
  ].join('\n'));

  // Code health — per file, worst first
  const healthOnly = (s: FileScore) => s.findings.filter(f => !/secret|no test file/i.test(f.text));
  const bad = scores.filter(s => healthOnly(s).length).slice(0, 10);
  const healthItems: ReportItem[] = bad.map(s => it(`Code health: ${s.file}`, healthOnly(s).map(f => {
    const e = explainHealthFinding(f.text);
    return `**${f.text.charAt(0).toUpperCase()}${f.text.slice(1)}**\n\n- **What it means:** ${e.what}\n- **Why it matters:** ${e.why}\n- **How to fix it:** ${e.fix}`;
  }).join('\n\n')));
  const healthOverview = it('Code health — overview', [
    `CodeRoof measured every program file: how long its functions are, how deeply blocks are nested, repeated code, unused exports and TODO notes (passwords are under *Security*, missing tests under *Test gaps*). ${bad.length ? `**${plural(bad.length, 'file')}** could be improved; each is explained below.` : '**Nothing to improve was found — the code is short, flat and has no repeated blocks.**'}`,
    '',
    '**The limits used:** a function over 50 lines, nesting deeper than 4 levels, a file over 400 lines, or 6+ lines repeated.',
  ].join('\n'));

  // Test gaps — overview + example tests
  const untested = gaps.endpoints.filter(e => !e.tested);
  const deps = new Set([...pkg.deps, ...pkg.devDeps]);
  const reach = (start: string) => {
    const seen = new Set<string>([start]);
    const todo = [start];
    const usesOf = new Map(index.files.map(f => [f.path, f.uses]));
    while (todo.length) {
      const cur = todo.pop()!;
      for (const u of usesOf.get(cur) ?? []) if (!seen.has(u)) { seen.add(u); todo.push(u); }
    }
    return seen;
  };
  const entryReach = map.entryPoints.map(e => ({ path: e.path, files: reach(e.path) }));
  const appFor = (file: string) => entryReach.find(e => e.path === file)?.path ?? entryReach.find(e => e.files.has(file))?.path ?? map.entryPoints[0]?.path ?? null;
  const testOverview = it('Test gaps — overview', [
    `**${plural(gaps.testFiles.length, 'test file')}** found${gaps.testFiles.length ? `: ${gaps.testFiles.map(code).join(', ')}` : ''}. ` +
      `**${gaps.untestedFiles.length} of ${sources.length} program files** have no test, and **${untested.length} of ${plural(gaps.endpoints.length, 'API endpoint')}** are never called by a test.`,
    '',
    'A test is a small program that runs your code with a known input and checks the answer automatically — so when a later change breaks something, you find out in seconds instead of from a user.',
    ...(untested.length ? ['', '**Endpoints no test calls** (example tests below):', '', ...untested.map(e => `- ${code(`${e.method.toUpperCase()} ${e.route}`)} — ${e.file}, line ${e.line}`)] : []),
    ...(gaps.untestedFiles.length ? ['', '**Files with no test** — test the functions they share first:', '', ...gaps.untestedFiles.slice(0, 30).map(f => `- ${code(f.file)}${f.exports.length ? ` — ${f.exports.slice(0, 6).map(code).join(', ')}` : ''}`)] : []),
  ].join('\n'));
  const byApp = new Map<string, typeof untested>();
  for (const e of untested.slice(0, MAX_ENDPOINT_EXAMPLES * 3)) { const k = appFor(e.file) ?? ''; byApp.set(k, [...(byApp.get(k) ?? []), e]); }
  const testItems: ReportItem[] = [...byApp.entries()].slice(0, 4).map(([app, eps]) => {
    const ex = endpointTestFile(eps, app || null, deps);
    return it(`Example tests for ${app || 'the app'} (${plural(eps.length, 'endpoint')})`, [
      `Save as \`${ex.file}\`. One test per endpoint that no test calls today — each sends a normal request and checks the server answers sensibly. Once they pass, copy one and change it to send bad input (for example an empty title, expecting 400) or an id that does not exist (expecting 404).`,
      '',
      '```' + ex.lang, ex.code, '```',
      '',
      `_${ex.note}_`,
    ].join('\n'));
  });

  const fileSections = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([topic, items]) => ({ topic: `Files in ${topic}`, items }));
  const sections: ReportSection[] = [
    { topic: 'Start here', items: startHere(root, index, map, pkg) },
    ...fileSections,
    { topic: 'Problems explained — Security', items: [secOverview, ...secItems] },
    { topic: 'Problems explained — Code health', items: [healthOverview, ...healthItems] },
    { topic: 'Test gaps', items: [testOverview, ...testItems] },
  ];
  if (notShown.length) {
    sections.push({ topic: 'More files', items: [it(`${notShown.length} more files without an explanation`, `To keep this guide readable, files without an explanation are shown one by one only up to ${MAX_FILE_PAGES}. Run \`/codebase-understand\` to explain these too:\n\n${notShown.map(m => `- ${code(m)}`).join('\n')}`)] });
  }
  const words = glossaryFor(sections.flatMap(s => s.items.map(i => i.answer)).join('\n'));
  if (words) sections.push({ topic: 'Words to know', items: [it('Words used in this guide', words)] });

  const times = [...cache.absorbed].map(id => byId.get(id)?.timestamp).filter((x): x is string => !!x).sort();
  const model: ReportModel = {
    variant: 'codebase',
    title: 'CodeRoof Codebase Guide · Pro',
    codeCount: 0,
    intro: `CodeRoof Pro · A complete, plain-language guide to ${index.project}, file by file. The facts, the problems and the test gaps are computed on this PC (0 AI tokens); each file's explanation was written by your IDE's AI in a /codebase-understand chat and shows its status. Explanations you disagreed with are left out. ${summarised} of ${sources.length} files explained.`,
    emptyText: 'No file explanations yet — run /codebase-understand in the chat first. Everything else below is already complete.',
    itemCount: summarised,
    projectName: index.project,
    generatedAt: now.toISOString(),
    from: times[0] ?? null,
    to: times.at(-1) ?? null,
    counts,
    agreedCount: agreed,
    tokens: { input: 0, output: 0 },
    sections,
    openTitles: [], reviewTitles: [], supersededTitles: [],
    rejectedTitles: rejected,
    olderTitles: [],
  };
  return { model, high: n('High') };
}

export interface GuideResult { file: string; summarised: number; files: number; agreed: number; high: number }

/** Scans (cache makes it quick), then writes coderoof-reports/CodeRoof-Codebase-Guide.<ext>. */
export async function exportCodebaseGuide(root: string, turns: readonly Turn[], format: ReportFormat, outDir = 'coderoof-reports'): Promise<GuideResult> {
  const index = await scanProject(root);
  const { model, high } = buildGuide(root, index, turns, new Date());
  const data = await renderModel(model, format);
  const dir = path.isAbsolute(outDir) ? outDir : path.join(root, outDir);
  fs.mkdirSync(dir, { recursive: true });
  let file = path.join(dir, `CodeRoof-Codebase-Guide.${format}`);
  try {
    fs.writeFileSync(file, data);
  } catch (err) {
    const code_ = (err as NodeJS.ErrnoException).code;
    if (code_ !== 'EBUSY' && code_ !== 'EPERM' && code_ !== 'EACCES') throw err;
    file = path.join(dir, `CodeRoof-Codebase-Guide-${new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)}.${format}`);
    fs.writeFileSync(file, data);
  }
  return { file, summarised: model.itemCount, files: index.files.filter(x => !x.test).length, agreed: model.agreedCount, high };
}
