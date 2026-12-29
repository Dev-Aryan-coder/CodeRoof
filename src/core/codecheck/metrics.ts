// 0-AI code facts for one file: size, functions, nesting, repeated blocks, TODOs, secrets, tests, unused exports.
// Heuristic (regex + brace/indent counting), language-agnostic enough for TS/JS/Java/Kotlin/C#/Go/C/Python.

import * as path from 'path';

export const LIMITS = { functionLines: 50, nesting: 4, fileLines: 400, dupWindow: 6 };

export interface FunctionInfo { name: string; start: number; end: number; lines: number; nesting: number; nestingLine: number }

export interface FileFacts {
  file: string;
  language: string;
  lines: number;
  codeLines: number;
  functions: FunctionInfo[];
  /** Repeated blocks of ≥ 6 lines inside this file: [first start, repeat start] (1-based). */
  duplicates: { first: number; again: number; lines: number }[];
  todos: number[];
  /** Line numbers that look like hard-coded secrets (values are never printed). */
  secrets: number[];
  /** Exports (JS/TS) not mentioned in any other project file. */
  unusedExports: string[];
  /** null = this file is a test; '' = no test found; else the test file path. */
  test: string | null;
}

const LANG: Record<string, string> = {
  '.ts': 'TypeScript', '.tsx': 'TypeScript', '.js': 'JavaScript', '.jsx': 'JavaScript', '.mjs': 'JavaScript',
  '.cjs': 'JavaScript', '.java': 'Java', '.kt': 'Kotlin', '.kts': 'Kotlin', '.py': 'Python', '.go': 'Go', '.cs': 'C#',
  '.c': 'C', '.h': 'C', '.cpp': 'C++', '.hpp': 'C++', '.cc': 'C++', '.rb': 'Ruby', '.php': 'PHP', '.swift': 'Swift',
  '.rs': 'Rust', '.scala': 'Scala', '.dart': 'Dart', '.vue': 'Vue', '.svelte': 'Svelte', '.sql': 'SQL',
  '.html': 'HTML', '.css': 'CSS', '.scss': 'SCSS',
};

const CONTROL = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'else', 'do', 'try', 'with', 'elif', 'foreach', 'using', 'lock', 'synchronized', 'new', 'typeof', 'await', 'sizeof', 'function']);

/** Removes string literals and comments so braces inside them are not counted. Keeps line structure. */
export function stripNoise(src: string, python: boolean): string[] {
  const lines = src.split(/\r?\n/);
  let inBlock = false;
  return lines.map(raw => {
    let s = '';
    let i = 0;
    while (i < raw.length) {
      if (inBlock) {
        const end = raw.indexOf('*/', i);
        if (end === -1) { i = raw.length; break; }
        inBlock = false; i = end + 2; continue;
      }
      const c = raw[i];
      if (!python && c === '/' && raw[i + 1] === '*') { inBlock = true; i += 2; continue; }
      if ((!python && c === '/' && raw[i + 1] === '/') || (python && c === '#')) break;
      if (c === '"' || c === "'" || c === '`') {
        const q = c; i++;
        while (i < raw.length && raw[i] !== q) i += raw[i] === '\\' ? 2 : 1;
        i++; s += q + q; continue;
      }
      s += c; i++;
    }
    return s;
  });
}

const FN_PATTERNS: RegExp[] = [
  /\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/,                                  // function foo(
  /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>/, // const foo = (…) =>
  /\bfunc\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/,                               // Go
  /\bfun\s+(?:<[^>]*>\s*)?(?:[\w.]+\.)?([A-Za-z_]\w*)\s*\(/,                     // Kotlin
  /\bfn\s+([A-Za-z_]\w*)/,                                                        // Rust
  /^\s*(?:(?:public|private|protected|internal|static|final|abstract|async|override|virtual|synchronized|export|default|get|set|readonly)\s+)*(?:[\w<>[\],.?]+\s+)?([A-Za-z_$][\w$]*)\s*\([^;]*\)\s*(?::\s*[^{;=]+)?(?:throws\s+[\w., ]+)?\s*\{?\s*$/, // method / Java / C#
];

export function functionName(line: string): string | null {
  for (const re of FN_PATTERNS) {
    const m = line.match(re);
    if (m && !CONTROL.has(m[1])) return m[1];
  }
  return null;
}

function braceFunctions(code: string[]): FunctionInfo[] {
  const out: FunctionInfo[] = [];
  for (let i = 0; i < code.length; i++) {
    const name = functionName(code[i]);
    if (!name) continue;
    // The body starts at the first "{" on this line or the next one (Java/C# style).
    // Skip braces in parameters like ({ a, b }) — prefer the "{" that ends the line, or the one after "=>".
    const line0 = code[i];
    const arrow = line0.indexOf('=>');
    let open = line0.trimEnd().endsWith('{') ? line0.lastIndexOf('{') : arrow >= 0 ? line0.indexOf('{', arrow) : line0.indexOf('{');
    let startLine = i;
    if (open === -1 && i + 1 < code.length && /^\s*\{/.test(code[i + 1])) { startLine = i + 1; open = code[i + 1].indexOf('{'); }
    if (open === -1) continue;
    let depth = 0, maxDepth = 0, maxLine = i, end = -1;
    for (let j = startLine; j < code.length && end === -1; j++) {
      const line = code[j];
      for (let k = j === startLine ? open : 0; k < line.length; k++) {
        if (line[k] === '{') { depth++; if (depth > maxDepth) { maxDepth = depth; maxLine = j; } }
        else if (line[k] === '}') { depth--; if (depth === 0) { end = j; break; } }
      }
    }
    if (end === -1) continue;
    out.push({ name, start: i + 1, end: end + 1, lines: end - i + 1, nesting: Math.max(0, maxDepth - 1), nestingLine: maxLine + 1 });
  }
  return out;
}

function pythonFunctions(code: string[]): FunctionInfo[] {
  const out: FunctionInfo[] = [];
  const indent = (l: string) => l.length - l.trimStart().length;
  for (let i = 0; i < code.length; i++) {
    const m = code[i].match(/^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/);
    if (!m) continue;
    const base = m[1].length;
    let end = i, maxDepth = 0, maxLine = i, unit = 0;
    for (let j = i + 1; j < code.length; j++) {
      if (!code[j].trim()) continue;
      const ind = indent(code[j]);
      if (ind <= base) break;
      end = j;
      if (!unit) unit = ind - base;
      const d = Math.round((ind - base) / unit) - 1;
      if (d > maxDepth) { maxDepth = d; maxLine = j; }
    }
    out.push({ name: m[2], start: i + 1, end: end + 1, lines: end - i + 1, nesting: maxDepth, nestingLine: maxLine + 1 });
  }
  return out;
}

/** Blocks of `w` meaningful lines that appear twice. Overlapping hits are merged. */
export function findDuplicates(code: string[], w = LIMITS.dupWindow): FileFacts['duplicates'] {
  const meaningful: { n: number; text: string }[] = [];
  code.forEach((l, i) => {
    const t = l.trim().replace(/\s+/g, ' ');
    if (t.length > 3 && !/^[{}()[\];,]+$/.test(t) && !/^(import|from|package|using|#include)\b/.test(t)) meaningful.push({ n: i + 1, text: t });
  });
  const seen = new Map<string, number>();
  const out: FileFacts['duplicates'] = [];
  let last: { prev: number; i: number } | null = null;
  for (let i = 0; i + w <= meaningful.length; i++) {
    const key = meaningful.slice(i, i + w).map(x => x.text).join('\n');
    const prev = seen.get(key);
    if (prev === undefined) { seen.set(key, i); continue; }
    if (i - prev < w) continue; // overlapping itself (e.g. the same line repeated)
    if (last && i === last.i + 1 && prev === last.prev + 1 && out.length) {
      // Same repeated block, one line longer.
      out[out.length - 1].lines = meaningful[i + w - 1].n - out[out.length - 1].again + 1;
    } else {
      out.push({ first: meaningful[prev].n, again: meaningful[i].n, lines: meaningful[i + w - 1].n - meaningful[i].n + 1 });
    }
    last = { prev, i };
  }
  return out;
}

const SECRET_LINE = [
  /\b(sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/, /\bgsk_[A-Za-z0-9]{20,}\b/, /\bAIza[0-9A-Za-z_-]{30,}\b/, /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/, /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s@/]{3,}@/i,
];
/** `password = "…"` style. The value is checked separately so key NAMES like 'app.authToken' are not flagged. */
const SECRET_ASSIGN = /\b[A-Za-z0-9_]*(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret)[A-Za-z0-9_]*\s*[:=]\s*["']([^"'\s$]{6,})["']/i;
const looksLikeKeyName = (v: string) => /^[A-Za-z][A-Za-z0-9]*([._-][A-Za-z0-9]+)+$/.test(v) && /[._-]/.test(v) && !/\d{4,}/.test(v);

function looksSecret(line: string): boolean {
  if (SECRET_LINE.some(re => re.test(line))) return true;
  const m = line.match(SECRET_ASSIGN);
  return !!m && !looksLikeKeyName(m[1]);
}

/** Exports the editor/runtime calls by name — never "unused". */
const ENTRY_POINTS = new Set(['activate', 'deactivate', 'main', 'handler', 'default']);

export function isTestFile(rel: string): boolean {
  const b = path.basename(rel);
  return /\.(test|spec)\.[^.]+$/.test(b) || /^test_.*\.py$/.test(b) || /_test\.(py|go)$/.test(b) ||
    /Tests?\.(java|kt|cs|scala)$/.test(b) || /(^|\/)(__tests__|tests?|spec)\//.test(rel);
}

/** Looks for a matching test file anywhere in the project. */
export function findTest(rel: string, all: readonly string[]): string | null | '' {
  if (isTestFile(rel)) return null;
  const ext = path.extname(rel);
  const base = path.basename(rel, ext);
  const names = new Set([
    `${base}.test`, `${base}.spec`, `test_${base}`, `${base}_test`, `${base}Test`, `${base}Tests`, `${base}IT`,
  ].map(s => s.toLowerCase()));
  const hit = all.find(f => f !== rel && names.has(path.basename(f, path.extname(f)).toLowerCase()));
  return hit ?? '';
}

export function analyzeFile(
  rel: string, src: string, opts: { allFiles?: readonly string[]; readOther?: (f: string) => string | null } = {},
): FileFacts {
  const ext = path.extname(rel).toLowerCase();
  const python = ext === '.py';
  const raw = src.split(/\r?\n/);
  const code = stripNoise(src, python);
  const functions = (python ? pythonFunctions(code) : braceFunctions(code));
  const todos: number[] = [];
  const secrets: number[] = [];
  raw.forEach((l, i) => {
    if (/\b(TODO|FIXME|HACK|XXX)\b/.test(l)) todos.push(i + 1);
    if (looksSecret(l)) secrets.push(i + 1);
  });

  // JS/TS: exports nobody else mentions.
  const unusedExports: string[] = [];
  if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(ext) && opts.allFiles && opts.readOther && !isTestFile(rel)) {
    const names = [...src.matchAll(/^\s*export\s+(?:async\s+)?(?:function\*?|const|let|var|class|interface|type|enum|abstract\s+class)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
    if (names.length) {
      const others = opts.allFiles.filter(f => f !== rel).map(f => opts.readOther!(f) ?? '');
      for (const n of names.filter(x => !ENTRY_POINTS.has(x))) {
        const re = new RegExp(`\\b${n.replace(/\$/g, '\\$')}\\b`);
        if (!others.some(t => re.test(t))) unusedExports.push(n);
      }
    }
  }

  return {
    file: rel,
    language: LANG[ext] ?? ext.slice(1),
    lines: raw.length,
    codeLines: code.filter(l => l.trim()).length,
    functions,
    duplicates: findDuplicates(code),
    todos,
    secrets,
    unusedExports,
    test: opts.allFiles ? findTest(rel, opts.allFiles) : '',
  };
}
