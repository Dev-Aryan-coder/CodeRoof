// `coderoof.js codecheck [files…]` — facts about code for /codereview, /codeunderstand, /codetest. 0 AI tokens.

import * as fs from 'fs';
import * as path from 'path';
import { MAX_BYTES, pickFiles, PickedFiles, walkProject } from './files';
import { analyzeFile, FileFacts, LIMITS } from './metrics';

export interface CodecheckResult { picked: PickedFiles; facts: FileFacts[] }

export function runCodecheck(root: string, named: string[] = [], now = Date.now()): CodecheckResult {
  const picked = pickFiles(root, named, now);
  const all = walkProject(root);
  const cache = new Map<string, string | null>();
  const read = (f: string) => {
    if (!cache.has(f)) {
      try {
        const abs = path.join(root, f);
        cache.set(f, fs.statSync(abs).size <= MAX_BYTES ? fs.readFileSync(abs, 'utf8') : null);
      } catch { cache.set(f, null); }
    }
    return cache.get(f)!;
  };
  const facts = picked.files.flatMap(f => {
    const src = read(f);
    return src === null ? [] : [analyzeFile(f, src, { allFiles: all, readOther: read })];
  });
  return { picked, facts };
}

export interface Finding { file: string; weight: number; text: string }

/** Everything worth saying about the files, worst first. */
export function findings(facts: readonly FileFacts[]): Finding[] {
  const out: Finding[] = [];
  for (const f of facts) {
    if (f.secrets.length) out.push({ file: f.file, weight: 5, text: `possible hard-coded secret at L${f.secrets.join(', L')} (value not shown) — move it to an environment variable` });
    for (const fn of f.functions.filter(x => x.lines > LIMITS.functionLines).sort((a, b) => b.lines - a.lines)) {
      out.push({ file: f.file, weight: 3, text: `function \`${fn.name}\` is ${fn.lines} lines (L${fn.start}–${fn.end}); over ${LIMITS.functionLines} — split it` });
    }
    for (const fn of f.functions.filter(x => x.nesting > LIMITS.nesting)) {
      out.push({ file: f.file, weight: 3, text: `\`${fn.name}\` nests ${fn.nesting} levels deep (L${fn.nestingLine}); over ${LIMITS.nesting} — return early or extract` });
    }
    if (f.lines > LIMITS.fileLines) out.push({ file: f.file, weight: 2, text: `file is ${f.lines} lines; over ${LIMITS.fileLines} — consider splitting` });
    for (const d of f.duplicates) out.push({ file: f.file, weight: 2, text: `L${d.again}–${d.again + d.lines - 1} repeats L${d.first}–${d.first + d.lines - 1} — reuse one function` });
    for (const e of f.unusedExports) out.push({ file: f.file, weight: 1, text: `export \`${e}\` is not used by any other file` });
    if (f.test === '' && f.functions.length) out.push({ file: f.file, weight: 1, text: 'no test file found' });
    if (f.todos.length) out.push({ file: f.file, weight: 1, text: `${f.todos.length} TODO/FIXME (L${f.todos.join(', L')})` });
  }
  return out.sort((a, b) => b.weight - a.weight);
}

const warn = (bad: boolean, s: string | number) => (bad ? `${s} ⚠` : String(s));

export function renderCodecheck(r: CodecheckResult): string {
  const { picked, facts } = r;
  const how = {
    named: 'the files you named',
    git: 'files changed since the last commit (git)',
    recent: 'files saved in the last 24 hours',
    none: '',
  }[picked.how];
  const out: string[] = [];
  if (!facts.length) {
    out.push('# CodeRoof code check — no files', '',
      'No changed code files found. Name the files, for example: `/codereview src/app.ts` or a folder: `/codereview src/api`.');
    for (const s of picked.skipped) out.push(`- skipped ${s.file}: ${s.why}`);
    return out.join('\n');
  }
  out.push(`# CodeRoof code check — ${facts.length} file${facts.length === 1 ? '' : 's'} (0 AI tokens)`, '');
  out.push(`Checked: ${how}${picked.more ? ` — ${picked.more} more not checked (name them to include)` : ''}.`, '');
  out.push('| File | Lines | Functions | Longest function | Deepest nesting | Repeated blocks | TODO | Test file |');
  out.push('|---|---|---|---|---|---|---|---|');
  for (const f of facts) {
    const longest = [...f.functions].sort((a, b) => b.lines - a.lines)[0];
    const deepest = Math.max(0, ...f.functions.map(x => x.nesting));
    out.push(`| ${f.file} | ${warn(f.lines > LIMITS.fileLines, f.lines)} | ${f.functions.length} | ` +
      `${longest ? warn(longest.lines > LIMITS.functionLines, `${longest.name} (${longest.lines})`) : '—'} | ` +
      `${warn(deepest > LIMITS.nesting, deepest)} | ${warn(f.duplicates.length > 0, f.duplicates.length)} | ${f.todos.length} | ` +
      `${f.test === null ? 'is a test' : f.test === '' ? (f.functions.length ? 'none ⚠' : '—') : f.test} |`);
  }
  const list = findings(facts);
  out.push('', '## Findings (worst first)', '');
  if (!list.length) out.push('- Nothing flagged by the local checks.');
  for (const x of list) out.push(`- ${x.weight >= 2 ? '⚠' : '○'} ${x.file}: ${x.text}`);
  for (const s of picked.skipped) out.push(`- skipped ${s.file}: ${s.why}`);
  out.push('', `Limits: function > ${LIMITS.functionLines} lines, nesting > ${LIMITS.nesting}, file > ${LIMITS.fileLines} lines, repeated block ≥ ${LIMITS.dupWindow} lines.`);
  return out.join('\n');
}
