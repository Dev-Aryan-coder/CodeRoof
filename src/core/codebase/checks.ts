// Phase 13 (Pro) — whole-codebase checks, all 0 AI and offline (except `npm audit`, only when asked for):
//   review   → codecheck metrics for every file, worst files first
//   testGaps → files / exports / endpoints that no test touches
//   security → hard-coded secrets, eval, shell + SQL injection patterns, open CORS, XSS sinks, TLS off, weak hashes,
//              .env committed to git; optional `npm audit`
// Secret VALUES are never printed — only file and line.

import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { findings, Finding } from '../codecheck';
import { analyzeFile, FileFacts, findTest } from '../codecheck/metrics';
import { CodebaseIndex, readProjectFile } from './scan';

/** Reads every indexed file once per check run. */
function reader(root: string) {
  const cache = new Map<string, string | null>();
  return (rel: string) => {
    if (!cache.has(rel)) cache.set(rel, readProjectFile(root, rel));
    return cache.get(rel)!;
  };
}

// ---- review ---------------------------------------------------------------------------------------------------

export interface FileScore { file: string; score: number; lines: number; findings: Finding[]; facts: FileFacts }

const REVIEW_MAX_FILES = 600;

export function reviewCodebase(root: string, index: CodebaseIndex): FileScore[] {
  const read = reader(root);
  const all = index.files.map(f => f.path);
  const files = index.files.filter(f => !f.test).sort((a, b) => b.lines - a.lines).slice(0, REVIEW_MAX_FILES);
  const scores: FileScore[] = [];
  for (const f of files) {
    const src = read(f.path);
    if (src === null) continue;
    const facts = analyzeFile(f.path, src, { allFiles: all, readOther: read });
    const fs_ = findings([facts]);
    scores.push({ file: f.path, score: fs_.reduce((n, x) => n + x.weight, 0), lines: f.lines, findings: fs_, facts });
  }
  return scores.sort((a, b) => b.score - a.score || b.lines - a.lines);
}

export function renderReview(scores: readonly FileScore[], top = 5): string {
  const bad = scores.filter(s => s.score > 0);
  const out = [
    `**${scores.length} files measured · ${bad.length} with something to fix** (0 AI tokens)`,
    '',
    '| # | File | Lines | Longest function | Deepest nesting | Repeats | Secrets | Test | Score |',
    '|---|---|---|---|---|---|---|---|---|',
    ...bad.slice(0, 20).map((s, i) => {
      const longest = Math.max(0, ...s.facts.functions.map(f => f.lines));
      const nest = Math.max(0, ...s.facts.functions.map(f => f.nesting));
      return `| ${i + 1} | \`${s.file}\` | ${s.lines} | ${longest} | ${nest} | ${s.facts.duplicates.length} | ${s.facts.secrets.length} | ${s.facts.test === '' ? 'none' : s.facts.test ? 'yes' : 'is a test'} | ${s.score} |`;
    }),
  ];
  if (!bad.length) out.push('| – | nothing to fix | | | | | | | |');
  out.push('', `### Worst ${Math.min(top, bad.length)} files — review these`, '');
  for (const s of bad.slice(0, top)) {
    out.push(`- \`${s.file}\``);
    for (const f of s.findings.slice(0, 4)) out.push(`  - ${f.text}`);
  }
  return out.join('\n');
}

// ---- test gaps -------------------------------------------------------------------------------------------------

export interface Endpoint { file: string; line: number; method: string; route: string; tested: boolean }
export interface TestGaps {
  testFiles: string[];
  untestedFiles: { file: string; exports: string[] }[];
  untestedExports: { file: string; name: string }[];
  endpoints: Endpoint[];
}

const ROUTE_PATTERNS: RegExp[] = [
  /\b(?:app|router|server|api|route)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/gi,                       // Express / Koa
  /@(Get|Post|Put|Patch|Delete|Request)Mapping\(\s*(?:value\s*=\s*|path\s*=\s*)?\{?\s*"([^"]+)"/g,                   // Spring
  /@(?:app|router|bp|blueprint|api)\.(get|post|put|patch|delete|route)\(\s*['"]([^'"]+)['"]/gi,                      // Flask / FastAPI
  /\b(?:Http)?(Get|Post|Put|Patch|Delete)\(\s*"([^"]+)"\s*\)\]/g,                                                   // ASP.NET [HttpGet("x")]
];

/** The route as it would appear in a test: params cut off ("/todos/:id" → "/todos/"). */
const routeStem = (r: string) => r.replace(/[:{<].*$/, '') || r;

export function findTestGaps(root: string, index: CodebaseIndex): TestGaps {
  const read = reader(root);
  const all = index.files.map(f => f.path);
  const testFiles = index.files.filter(f => f.test).map(f => f.path);
  const testText = testFiles.map(f => read(f) ?? '').join('\n');
  const untestedFiles: TestGaps['untestedFiles'] = [];
  const untestedExports: TestGaps['untestedExports'] = [];
  const endpoints: Endpoint[] = [];
  for (const f of index.files) {
    if (f.test) continue;
    if (findTest(f.path, all) === '' && (f.exports.length || f.lines > 30)) {
      // A file counts as tested when some test imports it by name.
      const base = path.posix.basename(f.path).replace(/\.[^.]+$/, '');
      if (!new RegExp(`['"\`/]${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\.[a-z]+)?['"\`]`).test(testText)) untestedFiles.push({ file: f.path, exports: f.exports });
    }
    for (const name of f.exports) {
      if (name.length > 2 && !new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`).test(testText)) untestedExports.push({ file: f.path, name });
    }
    const src = read(f.path);
    if (!src) continue;
    for (const re of ROUTE_PATTERNS) {
      for (const m of src.matchAll(re)) {
        const line = src.slice(0, m.index).split('\n').length;
        const route = m[2];
        endpoints.push({ file: f.path, line, method: m[1].toUpperCase().replace('REQUEST', 'ANY'), route, tested: testText.includes(routeStem(route)) });
      }
    }
  }
  return { testFiles, untestedFiles, untestedExports, endpoints };
}

export function renderTestGaps(g: TestGaps): string {
  const untestedRoutes = g.endpoints.filter(e => !e.tested);
  const out = [
    `**${g.testFiles.length} test file${g.testFiles.length === 1 ? '' : 's'} · ${g.untestedFiles.length} file${g.untestedFiles.length === 1 ? '' : 's'} without a test · ${untestedRoutes.length} of ${g.endpoints.length} endpoint${g.endpoints.length === 1 ? '' : 's'} never called by a test** (0 AI tokens)`,
    '',
    '### Endpoints',
    ...(g.endpoints.length ? g.endpoints.slice(0, 40).map(e => `- ${e.tested ? '✓' : '✗'} \`${e.method} ${e.route}\` — ${e.file}:${e.line}${e.tested ? '' : ' — **no test calls it**'}`) : ['- No HTTP endpoints found.']),
    '',
    '### Files without a test',
    ...(g.untestedFiles.length ? g.untestedFiles.slice(0, 30).map(f => `- \`${f.file}\`${f.exports.length ? ` — exports ${f.exports.slice(0, 6).map(e => `\`${e}\``).join(', ')}` : ''}`) : ['- Every file has a test.']),
    '',
    '### Exported names no test mentions',
    ...(g.untestedExports.length ? g.untestedExports.slice(0, 30).map(e => `- \`${e.name}\` in ${e.file}`) : ['- None.']),
  ];
  return out.join('\n');
}

// ---- security --------------------------------------------------------------------------------------------------

export type Severity = 'High' | 'Medium' | 'Low';
export interface SecurityIssue { file: string; line: number; severity: Severity; rule: string; text: string }

interface Rule { id: string; severity: Severity; text: string; re: RegExp; only?: RegExp }

const SECURITY_RULES: Rule[] = [
  { id: 'secret', severity: 'High', text: 'hard-coded secret (value hidden) — move it to an environment variable',
    re: /\b[A-Za-z0-9_]*(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret|private[_-]?key)[A-Za-z0-9_]*["']?\s*[:=]\s*["']([^"'\s$]{6,})["']/i },
  { id: 'secret', severity: 'High', text: 'cloud key / private key in the code (value hidden)',
    re: /AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bghp_[A-Za-z0-9]{30,}|\bgsk_[A-Za-z0-9]{30,}|\bsk-[A-Za-z0-9]{32,}|\bxox[bp]-[A-Za-z0-9-]{20,}/ },
  { id: 'sql-injection', severity: 'High', text: 'SQL built by joining strings with input — use parameters (`?` / `$1` / prepared statements)',
    re: /(?:["'`]\s*(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^"'`\n]*["'`]\s*\+\s*[\w.$[\]]+)|(?:`[^`]*\b(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^`]*\$\{)|(?:f["'][^"'\n]*\b(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^"'\n]*\{)|(?:["'](?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^"'\n]*%s[^"'\n]*["']\s*%)/i },
  { id: 'eval', severity: 'High', text: '`eval` / `new Function` runs text as code — avoid it', re: /(?<![\w.])eval\s*\(|\bnew\s+Function\s*\(/, only: /\.(m|c)?[jt]sx?$|\.py$|\.php$|\.rb$/i },
  { id: 'shell-injection', severity: 'High', text: 'shell command built from variables — use execFile/spawn with an argument list',
    re: /\b(?:exec|execSync)\s*\(\s*(?:`[^`]*\$\{|["'][^"']*["']\s*\+)|\bos\.system\s*\(\s*f?["'][^"']*(?:\{|["']\s*\+)|\bsubprocess\.\w+\([^)]*shell\s*=\s*True|Runtime\.getRuntime\(\)\.exec\([^)]*\+/ },
  { id: 'open-cors', severity: 'Medium', text: 'CORS open to every website — list the allowed origins',
    re: /\bcors\(\s*\)|Access-Control-Allow-Origin["']?\s*,\s*["']\*|\borigin\s*:\s*["']\*["']|@CrossOrigin\(\s*(?:origins\s*=\s*)?"\*"|allowedOrigins\(\s*"\*"|CORS_ALLOW_ALL_ORIGINS\s*=\s*True|AllowAnyOrigin\(\)/ },
  { id: 'xss', severity: 'Medium', text: 'HTML inserted without escaping — risk of XSS', re: /dangerouslySetInnerHTML|\.innerHTML\s*=(?!=)|\bv-html=/ },
  { id: 'tls-off', severity: 'Medium', text: 'TLS certificate checks switched off', re: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED|verify\s*=\s*False\b|InsecureSkipVerify\s*:\s*true/ },
  { id: 'weak-hash', severity: 'Low', text: 'MD5/SHA-1 is too weak for passwords — use bcrypt/argon2', re: /createHash\(\s*["'](?:md5|sha1)["']\)|hashlib\.(?:md5|sha1)\(|MessageDigest\.getInstance\(\s*"(?:MD5|SHA-1)"/ },
];

const SEV_ORDER: Record<Severity, number> = { High: 0, Medium: 1, Low: 2 };

export interface SecurityResult { issues: SecurityIssue[]; scanned: number; audit: AuditSummary | null; envInGit: string[] }
export interface AuditSummary { ok: boolean; critical: number; high: number; moderate: number; low: number; packages: string[]; error?: string }

/** `npm audit` — contacts the npm registry, so it only runs when the user asks (`/codebase-security audit`). */
export function npmAudit(root: string): AuditSummary | null {
  if (!fs.existsSync(path.join(root, 'package.json'))) return null;
  let out = '';
  try {
    out = execFileSync('npm', ['audit', '--json', '--omit=dev'], { cwd: root, encoding: 'utf8', timeout: 60_000, shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  } catch (err) {
    out = String((err as { stdout?: string }).stdout ?? ''); // npm audit exits 1 when it finds something
  }
  try {
    const j = JSON.parse(out);
    const v = j.metadata?.vulnerabilities ?? {};
    return { ok: true, critical: v.critical ?? 0, high: v.high ?? 0, moderate: v.moderate ?? 0, low: v.low ?? 0, packages: Object.keys(j.vulnerabilities ?? {}).slice(0, 15) };
  } catch {
    return { ok: false, critical: 0, high: 0, moderate: 0, low: 0, packages: [], error: 'npm audit did not run (no lock file or no network?)' };
  }
}

/** .env-style files that git tracks (their content is never read). */
function envFilesInGit(root: string): string[] {
  try {
    const out = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000, windowsHide: true });
    return out.split(/\r?\n/).filter(f => /(^|\/)\.env(\.|$)/.test(f) && !/\.(example|sample|template)$/.test(f));
  } catch { return []; }
}

export function securityCheck(root: string, index: CodebaseIndex, opts: { audit?: boolean } = {}): SecurityResult {
  const read = reader(root);
  const issues: SecurityIssue[] = [];
  for (const f of index.files) {
    if (f.test) continue; // fake keys in tests are normal
    const src = read(f.path);
    if (!src) continue;
    const lines = src.split(/\r?\n/);
    lines.forEach((text, i) => {
      if (text.length > 2000) return;
      const seen = new Set<string>();
      for (const r of SECURITY_RULES) {
        if (r.only && !r.only.test(f.path)) continue;
        if (seen.has(r.id) || !r.re.test(text)) continue;
        if (r.id === 'secret' && /process\.env|os\.environ|getenv|System\.getenv|\$\{\{|<your|example|changeme|placeholder|xxxx/i.test(text)) continue;
        seen.add(r.id);
        issues.push({ file: f.path, line: i + 1, severity: r.severity, rule: r.id, text: r.text });
      }
    });
  }
  const envInGit = envFilesInGit(root);
  for (const e of envInGit) issues.push({ file: e, line: 0, severity: 'High', rule: 'env-in-git', text: 'secrets file is committed to git — remove it from git and add it to .gitignore (content not read)' });
  issues.sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
  return { issues, scanned: index.files.length, audit: opts.audit ? npmAudit(root) : null, envInGit };
}

export function renderSecurity(r: SecurityResult): string {
  const n = (s: Severity) => r.issues.filter(i => i.severity === s).length;
  const flagged = [...new Set(r.issues.filter(i => i.line > 0).map(i => i.file))];
  const out = [
    `**${r.scanned} files checked · ${n('High')} high · ${n('Medium')} medium · ${n('Low')} low** (0 AI tokens; secret values are never shown)`,
    '',
    '| Severity | Where | Problem |',
    '|---|---|---|',
    ...(r.issues.length ? r.issues.slice(0, 60).map(i => `| ${i.severity} | \`${i.file}${i.line ? `:${i.line}` : ''}\` | ${i.text} |`) : ['| – | – | No problems found by the local checks. |']),
  ];
  if (r.issues.length > 60) out.push(`| … | | ${r.issues.length - 60} more |`);
  if (r.audit) {
    out.push('', '### Dependencies (npm audit)');
    out.push(r.audit.ok
      ? `- ${r.audit.critical} critical · ${r.audit.high} high · ${r.audit.moderate} moderate · ${r.audit.low} low${r.audit.packages.length ? ` — ${r.audit.packages.map(p => `\`${p}\``).join(', ')}` : ''}`
      : `- ${r.audit.error}`);
  } else {
    out.push('', '_Dependencies were not checked — type `/codebase-security audit` to run `npm audit` (it contacts the npm registry)._');
  }
  out.push('', `### Flagged files (${flagged.length}) — only these need an AI look`, ...(flagged.length ? flagged.slice(0, 15).map(f => `- \`${f}\``) : ['- none']));
  return out.join('\n');
}
