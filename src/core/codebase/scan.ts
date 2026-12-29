// Phase 13 (Pro) — whole-codebase scan. 0 AI, no network.
// Walks the project (respecting .gitignore when it is a git repo), skips binaries, vendor/build folders, files over
// 200 KB and — always — secret files (.env*, keys, certificates). Each file gets a content hash, so a second run only
// re-reads files that changed (size + mtime unchanged → the previous entry is reused as is).

import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { CODE_EXT, inSkippedDir, isSecretFile, walkProject } from '../codecheck/files';
import { isTestFile } from '../codecheck/metrics';

export const CODEBASE = {
  maxBytes: 200 * 1024,
  maxFiles: 3000,
  /** Files per /codebase-understand batch (one chat answer). */
  batch: 8,
  /** Code lines per batch. */
  batchLines: 350,
};

export interface IndexedFile {
  path: string;
  language: string;
  size: number;
  lines: number;
  mtimeMs: number;
  /** sha1 of the content — the cache key for summaries. */
  hash: string;
  /** Raw import specifiers as written in the file. */
  imports: string[];
  /** Project files this file imports (resolved). */
  uses: string[];
  /** Exported / public names. */
  exports: string[];
  test: boolean;
  /** Has a "main" entry (Java main, Python __main__, Go package main). */
  main: boolean;
}

export interface CodebaseIndex {
  version: 1;
  generatedAt: string;
  project: string;
  files: IndexedFile[];
  skipped: { secret: number; binary: number; tooBig: number; notCode: number };
  /** Files whose content changed (or are new) since the previous scan. */
  changed: string[];
  /** Files that were in the previous scan and are gone now. */
  removed: string[];
}

export function codebaseDir(root: string): string { return path.join(root, '.coderoof', 'codebase'); }
const indexFile = (root: string) => path.join(codebaseDir(root), 'index.json');

const LANG: Record<string, string> = {
  '.ts': 'TypeScript', '.tsx': 'TypeScript', '.js': 'JavaScript', '.jsx': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript',
  '.java': 'Java', '.kt': 'Kotlin', '.kts': 'Kotlin', '.py': 'Python', '.go': 'Go', '.cs': 'C#', '.c': 'C', '.h': 'C',
  '.cpp': 'C++', '.hpp': 'C++', '.cc': 'C++', '.rb': 'Ruby', '.php': 'PHP', '.swift': 'Swift', '.rs': 'Rust', '.scala': 'Scala',
  '.dart': 'Dart', '.vue': 'Vue', '.svelte': 'Svelte', '.sql': 'SQL', '.html': 'HTML', '.css': 'CSS', '.scss': 'SCSS',
};
export const languageOf = (rel: string) => LANG[path.extname(rel).toLowerCase()] ?? 'Other';

/** Every candidate file: git's list (tracked + untracked, minus .gitignore'd) when possible, else a folder walk. */
export function listProjectFiles(root: string): string[] {
  let files: string[] | null = null;
  try {
    const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true,
    });
    // Only trust git when root IS the repository top (not a sub-folder of some other repo).
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim();
    if (path.resolve(top).toLowerCase() === path.resolve(root).toLowerCase()) files = out.split('\0').filter(Boolean);
  } catch { /* not a git repo / git missing */ }
  if (!files) files = walkProject(root, 20_000, () => true);
  return [...new Set(files.map(f => f.replace(/\\/g, '/')))].filter(f => !inSkippedDir(f)).sort();
}

function looksBinary(buf: Buffer): boolean {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

// ---- imports / exports (regex-level: good enough for a map, never executed) -----------------------------------

const JS = /\.(m|c)?[jt]sx?$|\.vue$|\.svelte$/i;

export function extractImports(rel: string, src: string): string[] {
  const out = new Set<string>();
  const add = (re: RegExp) => { for (const m of src.matchAll(re)) if (m[1]) out.add(m[1]); };
  if (JS.test(rel)) {
    add(/\bimport\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?['"]([^'"\n]+)['"]/g);
    add(/\bexport\s+(?:\*|\{[^}]*\})\s+from\s+['"]([^'"\n]+)['"]/g);
    add(/\brequire\(\s*['"]([^'"\n]+)['"]\s*\)/g);
    add(/\bimport\(\s*['"]([^'"\n]+)['"]\s*\)/g);
  } else if (/\.py$/i.test(rel)) {
    add(/^\s*from\s+([.\w]+)\s+import\b/gm);
    add(/^\s*import\s+([\w.]+)/gm);
  } else if (/\.(java|kt|kts|scala)$/i.test(rel)) {
    add(/^\s*import\s+(?:static\s+)?([\w.]+)/gm);
  } else if (/\.go$/i.test(rel)) {
    add(/^\s*import\s+(?:\w+\s+)?"([^"]+)"/gm);
    for (const block of src.matchAll(/^\s*import\s*\(([\s\S]*?)\)/gm)) for (const m of block[1].matchAll(/"([^"]+)"/g)) out.add(m[1]);
  } else if (/\.cs$/i.test(rel)) {
    add(/^\s*using\s+([\w.]+)\s*;/gm);
  } else if (/\.(c|h|cpp|hpp|cc)$/i.test(rel)) {
    add(/^\s*#include\s+"([^"]+)"/gm);
  } else if (/\.(rb)$/i.test(rel)) {
    add(/^\s*require(?:_relative)?\s+['"]([^'"]+)['"]/gm);
  } else if (/\.php$/i.test(rel)) {
    add(/\b(?:require|include)(?:_once)?\s*\(?\s*['"]([^'"]+)['"]/g);
  }
  return [...out].slice(0, 60);
}

/** Keys of the object literal starting at `from` (just after "{"), top level only: `{ a, b: { c }, d() {} }` → a, b, d. */
function topLevelKeys(src: string, from: number): string[] {
  const keys: string[] = [];
  let depth = 0;
  let token = '';
  let expectKey = true;
  const take = () => { if (expectKey && token.trim()) keys.push(token.trim()); };
  for (let i = from; i < src.length && i < from + 20_000; i++) {
    const ch = src[i];
    if (ch === '{' || ch === '(' || ch === '[') {
      if (depth === 0) { take(); expectKey = false; }
      depth++;
      continue;
    }
    if (ch === '}' || ch === ')' || ch === ']') {
      if (depth === 0) { take(); break; }
      depth--;
      continue;
    }
    if (depth) continue;
    if (ch === ',') { take(); token = ''; expectKey = true; continue; }
    if (ch === ':') { take(); token = ''; expectKey = false; continue; }
    if (expectKey) token += ch;
  }
  return keys.map(k => k.replace(/^\.\.\./, '').replace(/^(async|get|set)\s+/, '').trim()).filter(k => /^[A-Za-z_$][\w$]*$/.test(k));
}

export function extractExports(rel: string, src: string): string[] {
  const out = new Set<string>();
  const add = (re: RegExp) => { for (const m of src.matchAll(re)) if (m[1]) out.add(m[1]); };
  if (JS.test(rel)) {
    add(/\bexport\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g);
    add(/\bexports\.([A-Za-z_$][\w$]*)\s*=/g);
    for (const m of src.matchAll(/\bmodule\.exports\s*=\s*\{/g)) for (const k of topLevelKeys(src, m.index! + m[0].length)) out.add(k);
    const single = src.match(/\bmodule\.exports\s*=\s*([A-Za-z_$][\w$]*)\s*;?\s*$/m);
    if (single) out.add(single[1]);
  } else if (/\.py$/i.test(rel)) {
    add(/^(?:async\s+)?def\s+([A-Za-z]\w*)/gm);
    add(/^class\s+([A-Za-z]\w*)/gm);
  } else if (/\.(java|kt|cs|scala)$/i.test(rel)) {
    add(/\bpublic\s+(?:abstract\s+|final\s+|static\s+|sealed\s+|partial\s+)*(?:class|interface|enum|record)\s+(\w+)/g);
    if (/\.kt$/i.test(rel)) add(/^(?:data\s+|open\s+|sealed\s+)?(?:class|object|interface)\s+(\w+)/gm);
  } else if (/\.go$/i.test(rel)) {
    add(/^func\s+(?:\([^)]*\)\s*)?([A-Z]\w*)/gm);
  }
  return [...out].slice(0, 40);
}

const hasMain = (rel: string, src: string) =>
  /public\s+static\s+void\s+main\s*\(/.test(src) || /if\s+__name__\s*==\s*['"]__main__['"]/.test(src) ||
  (/\.go$/i.test(rel) && /^package\s+main\b/m.test(src)) || /\bfun\s+main\s*\(/.test(src);

const RESOLVE_EXT = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.py', '/index.ts', '/index.tsx', '/index.js', '/index.jsx', '/__init__.py'];

/** Turns import specifiers into project file paths (relative imports, Python modules, Java packages). */
export function resolveImports(rel: string, imports: readonly string[], all: ReadonlySet<string>, byJavaName: ReadonlyMap<string, string>): string[] {
  const out = new Set<string>();
  const dir = path.posix.dirname(rel);
  const tryPath = (base: string) => {
    for (const ext of RESOLVE_EXT) {
      const p = path.posix.normalize(base + ext);
      if (all.has(p)) return p;
    }
    // TypeScript ESM style: import './x.js' while the file is x.ts
    const swapped = base.replace(/\.(m|c)?js$/, '.ts');
    return swapped !== base && all.has(path.posix.normalize(swapped)) ? path.posix.normalize(swapped) : null;
  };
  for (const spec of imports) {
    let hit: string | null = null;
    if (spec.startsWith('.') && !/\.py$/i.test(rel)) hit = tryPath(path.posix.join(dir, spec));
    else if (/\.py$/i.test(rel)) {
      const dots = spec.match(/^\.+/)?.[0].length ?? 0;
      const mod = spec.slice(dots).replace(/\./g, '/');
      const base = dots ? path.posix.join(dir, ...Array(Math.max(0, dots - 1)).fill('..'), mod) : mod;
      hit = tryPath(base) ?? (dots ? null : tryPath(path.posix.join(dir, mod)));
    } else if (/\.(java|kt|scala)$/i.test(rel)) hit = byJavaName.get(spec) ?? null;
    else if (spec.startsWith('/') || spec.startsWith('@/') || spec.startsWith('~/')) hit = tryPath(spec.replace(/^[@~]?\//, 'src/')) ?? tryPath(spec.slice(1));
    else if (/\.(c|h|cpp|hpp|cc|rb|php)$/i.test(rel)) hit = tryPath(path.posix.join(dir, spec));
    if (hit && hit !== rel) out.add(hit);
  }
  return [...out];
}

export function readIndex(root: string): CodebaseIndex | null {
  try { return JSON.parse(fs.readFileSync(indexFile(root), 'utf8')) as CodebaseIndex; } catch { return null; }
}

export interface ScanOptions {
  /** Called every few files: (done, total). */
  onProgress?: (done: number, total: number) => void;
  /** Return true to stop early (the files scanned so far are kept — the next scan continues from the cache). */
  shouldStop?: () => boolean;
}

/** Scans the project and writes .coderoof/codebase/index.json. Async only to let the editor show progress. */
export async function scanProject(root: string, opts: ScanOptions = {}): Promise<CodebaseIndex> {
  const prev = readIndex(root);
  const prevByPath = new Map((prev?.files ?? []).map(f => [f.path, f]));
  const skipped = { secret: 0, binary: 0, tooBig: 0, notCode: 0 };
  const candidates: string[] = [];
  for (const rel of listProjectFiles(root)) {
    if (isSecretFile(rel)) { skipped.secret++; continue; }
    if (!CODE_EXT.has(path.extname(rel).toLowerCase())) { skipped.notCode++; continue; }
    candidates.push(rel);
  }
  const files: IndexedFile[] = [];
  const changed: string[] = [];
  const total = Math.min(candidates.length, CODEBASE.maxFiles);
  for (let i = 0; i < total; i++) {
    if (i % 25 === 0) {
      opts.onProgress?.(i, total);
      await new Promise(r => setImmediate(r));
      if (opts.shouldStop?.()) break;
    }
    const rel = candidates[i];
    const abs = path.join(root, rel);
    let st: fs.Stats;
    try { st = fs.statSync(abs); } catch { continue; }
    if (!st.isFile()) continue;
    if (st.size > CODEBASE.maxBytes) { skipped.tooBig++; continue; }
    const old = prevByPath.get(rel);
    if (old && old.size === st.size && old.mtimeMs === st.mtimeMs) { files.push(old); continue; }
    let buf: Buffer;
    try { buf = fs.readFileSync(abs); } catch { continue; }
    if (looksBinary(buf)) { skipped.binary++; continue; }
    const src = buf.toString('utf8');
    const hash = createHash('sha1').update(buf).digest('hex');
    if (!old || old.hash !== hash) changed.push(rel);
    files.push({
      path: rel, language: languageOf(rel), size: st.size, lines: src.split(/\r?\n/).length, mtimeMs: st.mtimeMs, hash,
      imports: extractImports(rel, src), uses: [], exports: extractExports(rel, src), test: isTestFile(rel), main: hasMain(rel, src),
    });
  }
  opts.onProgress?.(total, total);

  // Resolve imports once every file is known.
  const all = new Set(files.map(f => f.path));
  const byJavaName = new Map<string, string>();
  for (const f of files) {
    const m = f.path.match(/(?:^|\/)(?:src\/main\/(?:java|kotlin)\/)?(.+)\.(java|kt|scala)$/);
    if (m) byJavaName.set(m[1].replace(/\//g, '.'), f.path);
  }
  for (const f of files) f.uses = resolveImports(f.path, f.imports, all, byJavaName);

  const index: CodebaseIndex = {
    version: 1, generatedAt: new Date().toISOString(), project: path.basename(path.resolve(root)), files, skipped, changed,
    removed: [...prevByPath.keys()].filter(p => !all.has(p)),
  };
  fs.mkdirSync(codebaseDir(root), { recursive: true });
  fs.writeFileSync(indexFile(root), JSON.stringify(index, null, 1));
  return index;
}

/** Reads a scanned file's current text (null if gone / unreadable). */
export function readProjectFile(root: string, rel: string): string | null {
  try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return null; }
}
