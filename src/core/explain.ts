// Explaining code piece by piece. 0 AI here:
//  - explainText: what the assistant gets — every file cut into blocks, with the numbered code and where it is used
//  - weave: puts the real code next to each explanation, so that a reader never has to search for the line numbers
//  - missingBlocks: which pieces the assistant left out

import * as fs from 'fs';
import * as path from 'path';
import { CodeBlock, splitBlocks } from './codecheck/blocks';
import { MAX_BYTES, pickFiles, usable, walkProject } from './codecheck/files';
import { analyzeFile } from './codecheck/metrics';
import { hasSeenCode, readSeenCode, saveSeenCode } from './codeStore';
import { maskCode } from './sanitizer';
import { isFileCodeKind, Turn } from './types';

/** Code lines in one answer. More would make the explanation short and shallow. */
export const PART_LINES = 220;
/** A longer block (a table of values ...) is shown with its beginning and end only. */
const SHOWN = 90, HEAD = 60, TAIL = 12;
const SEARCH_FILES = 1500, SEARCH_MS = 3000;

export interface SeenFile { path: string; text: string }

const LANG: Record<string, string> = { '.ts': 'ts', '.tsx': 'tsx', '.js': 'js', '.jsx': 'jsx', '.mjs': 'js', '.cjs': 'js', '.py': 'python', '.java': 'java', '.kt': 'kotlin', '.go': 'go', '.rs': 'rust', '.cs': 'csharp', '.rb': 'ruby', '.php': 'php', '.html': 'html', '.css': 'css', '.scss': 'scss', '.sql': 'sql', '.vue': 'vue', '.cpp': 'cpp', '.cc': 'cpp', '.c': 'c', '.h': 'c', '.swift': 'swift', '.dart': 'dart', '.scala': 'scala', '.svelte': 'svelte' };
const span = (b: { from: number; to: number }) => (b.from === b.to ? `L${b.from}` : `L${b.from}–${b.to}`);
const linesOf = (text: string) => maskCode(text).replace(/\r\n?/g, '\n').split('\n');

/** Lines from–to with their numbers, in a code fence that the code itself cannot close. */
export function numbered(lines: readonly string[], from: number, to: number, file: string): string {
  const w = String(to).length, row = (n: number) => `${String(n).padStart(w)} | ${lines[n - 1] ?? ''}`.trimEnd(), out: string[] = [];
  if (to - from + 1 > SHOWN) {
    for (let n = from; n < from + HEAD; n++) out.push(row(n));
    out.push(`${' '.repeat(w)} … ${to - from + 1 - HEAD - TAIL} more lines, not shown …`);
    for (let n = to - TAIL + 1; n <= to; n++) out.push(row(n));
  } else for (let n = from; n <= to; n++) out.push(row(n));
  const fence = out.some(l => l.includes('```')) ? '~~~~' : '```';
  return `${fence}${LANG[path.extname(file).toLowerCase()] ?? ''}\n${out.join('\n')}\n${fence}`;
}

// ---- what the assistant gets

export interface PlannedBlock { file: string; block: CodeBlock }
/** Blocks of all files in reading order, cut into parts that fit into one good answer. */
export function planParts(files: readonly SeenFile[], max = PART_LINES): PlannedBlock[][] {
  const parts: PlannedBlock[][] = [];
  let size = 0;
  for (const f of files) for (const block of splitBlocks(f.path, f.text)) {
    const n = Math.min(block.to - block.from + 1, SHOWN);
    if (!parts.length || (size && size + n > max)) { parts.push([]); size = 0; }
    parts[parts.length - 1].push({ file: f.path, block }); size += n;
  }
  return parts;
}

/** `src/app.js part 2` → the names and the part number. */
export function partOf(args: readonly string[]): { names: string[]; part: number } {
  const m = /(?:^|\s)part\s*(\d{1,3})(?=\s|$)/i.exec(args.join(' '));
  if (!m) return { names: [...args], part: 1 };
  const at = args.findIndex((a, i) => /^part\d*$/i.test(a) && (/\d$/.test(a) || /^\d{1,3}$/.test(args[i + 1] ?? '')));
  return { names: args.filter((_, i) => at < 0 || (i !== at && !(/^part$/i.test(args[at]) && i === at + 1))), part: Math.max(1, Number(m[1])) };
}

const COMMON = new Set(['constructor', 'init', '__init__', 'main', 'get', 'set', 'run', 'default', 'setup', 'imports', 'exports', 'comment', 'toString', 'render', 'index', 'name', 'data', 'type', 'value', 'module', 'router', 'app']);
const nameIn = (b: CodeBlock) => { const t = b.title.replace(/, part \d+ of \d+$/, '').split(' · ').pop()!, n = /([A-Za-z_$][\w$]*)(?:\(\))?$/.exec(t)?.[1] ?? ''; return b.kind !== 'imports' && b.kind !== 'markup' && (b.kind !== 'route' || t.endsWith('()')) && n.length > 2 && !COMMON.has(n) ? n : null; };
const IMPORT_LINE = /^\s*(?:import\b|from\s|use\s|using\s|#include|require\b|export\s.*\bfrom\b)|\brequire\s*\(/;

/** Where the names of the blocks stand in the project, and which files load each file. Found by name, so it is a hint. */
function whereUsed(root: string, files: readonly SeenFile[], names: ReadonlySet<string>) {
  const uses = new Map<string, { file: string; line: number }[]>(), importedBy = new Map<string, Set<string>>(), stop = Date.now() + SEARCH_MS;
  const stems = files.map(f => { const b = path.basename(f.path).replace(/\.[^.]+$/, ''); return { file: f.path, stem: /^(?:index|__init__|mod)$/.test(b) ? path.basename(path.dirname(f.path)) : b }; }).filter(s => s.stem && s.stem !== '.');
  const own = new Map(files.map(f => [f.path, f.text]));
  const list = [...own.keys(), ...walkProject(root).filter(f => !own.has(f)).slice(0, SEARCH_FILES)];
  for (const f of list) {
    if (Date.now() > stop) break;
    let text = own.get(f);
    if (text === undefined) try { const abs = path.join(root, f); if (fs.statSync(abs).size > MAX_BYTES) continue; text = fs.readFileSync(abs, 'utf8'); } catch { continue; }
    text.split('\n').forEach((l, i) => {
      const load = IMPORT_LINE.test(l);
      if (load) for (const s of stems) if (s.file !== f && new RegExp(`(?:^|[^\\w$-])${s.stem.replace(/[^\w]/g, '\\$&')}(?![\\w$-])`).test(l)) (importedBy.get(s.file) ?? importedBy.set(s.file, new Set()).get(s.file)!).add(f);
      if (load || /^\s*(?:\/\/|\*|#(?!include))/.test(l)) return;
      for (const w of new Set(l.match(/[A-Za-z_$][\w$]*/g) ?? [])) if (names.has(w)) (uses.get(w) ?? uses.set(w, []).get(w)!).push({ file: f, line: i + 1 });
    });
  }
  return { uses, importedBy };
}

export function readSeen(root: string, names: readonly string[], before = Infinity): SeenFile[] {
  const out: SeenFile[] = [];
  for (const n of names) {
    if (usable(root, n) !== null) continue;
    const abs = path.resolve(root, n);
    try { if (fs.statSync(abs).mtimeMs > before) continue; out.push({ path: path.relative(root, abs).split(path.sep).join('/'), text: fs.readFileSync(abs, 'utf8') }); } catch { /* gone meanwhile */ }
  }
  return out;
}

export function explainText(root: string, args: readonly string[], now = Date.now()): string {
  const { names, part } = partOf(args), picked = pickFiles(root, names, now), files = readSeen(root, picked.files), parts = planParts(files);
  if (!parts.length) return ['# CodeRoof explain — no files', '', 'No changed code files found. Name the files, for example: `/codeunderstand src/app.js`.', ...picked.skipped.map(s => `- skipped ${s.file}: ${s.why}`)].join('\n');
  const nr = Math.min(part, parts.length), mine = parts[nr - 1], inPart = [...new Set(mine.map(p => p.file))], cmd = `/codeunderstand ${files.map(f => f.path).join(' ')}`;
  const blockNames = new Set(mine.map(p => nameIn(p.block)).filter((n): n is string => !!n)), found = whereUsed(root, files, blockNames);
  const out = [`# CodeRoof explain — part ${nr} of ${parts.length}, ${mine.length} blocks (0 AI tokens)`, '',
    `First line of your answer: \`**Files:** ${files.map(f => f.path).join(', ')}\``,
    ...(parts.length > 1 ? [`Second line: \`**Part:** ${nr} of ${parts.length}\``] : []),
    ...(nr < parts.length ? [`Last line: "This was part ${nr} of ${parts.length}. For the next part type: \`${cmd.length < 300 ? cmd : '/codeunderstand <the same files>'} part ${nr + 1}\`"`] : []),
    ...(picked.more ? [`${picked.more} more files were left out. Say so, and that they can be named.`] : []),
    ...picked.skipped.map(s => `Skipped ${s.file}: ${s.why}`), ''];
  for (const f of files.filter(x => inPart.includes(x.path))) {
    const lines = linesOf(f.text), facts = analyzeFile(f.path, f.text), by = [...found.importedBy.get(f.path) ?? []];
    out.push(`### ${f.path}`, '', `${facts.language}, ${lines.length - (lines[lines.length - 1] === '' ? 1 : 0)} lines. ${by.length ? `Loaded by: ${by.slice(0, 6).join(', ')}${by.length > 6 ? ` and ${by.length - 6} more` : ''}.` : 'No other file seems to load it.'}`, '');
    for (const { block: b } of mine.filter(p => p.file === f.path)) {
      const n = nameIn(b), at = n ? (found.uses.get(n) ?? []).filter(u => u.file !== f.path || u.line < b.from || u.line > b.to) : [];
      out.push(`#### ${span(b)} · ${b.title}`, ...(at.length ? [`\`${n}\` is named at: ${at.slice(0, 5).map(u => `${u.file}:${u.line}`).join(', ')}${at.length > 5 ? ` and ${at.length - 5} more places` : ''}`] : []), numbered(lines, b.from, b.to, f.path), '');
    }
  }
  return out.join('\n').trimEnd();
}

/** One file for /codebase-understand: its blocks with their code. Of a very long file the later blocks are only named. */
export function blocksText(root: string, file: string, max: number): string {
  const [f] = readSeen(root, [file]);
  if (!f) return `### ${file}`;
  const lines = linesOf(f.text), out = [`### ${f.path}`, ''];
  let size = 0;
  for (const b of splitBlocks(f.path, f.text)) {
    size += Math.min(b.to - b.from + 1, SHOWN);
    out.push(`#### ${span(b)} · ${b.title}`, size > max ? '(read these lines in the file)' : numbered(lines, b.from, b.to, f.path), '');
  }
  return out.join('\n').trimEnd();
}

// ---- what the reader gets

const HEADING = /^(#{2,6})\s+(.+)$/;
/** "L12–20", "L12-L20", "L12", "lines 12 to 20" in a heading. */
const RANGE = /(?:\bL|\blines?\s+)(\d{1,6})(?:\s*(?:[–—-]|to)\s*L?(\d{1,6}))?/i;

interface Spot { at: number; level: number; file: SeenFile; from: number; to: number; exact: boolean }
/** Headings of the answer that stand for lines of a file. */
function spots(answer: string, files: readonly SeenFile[]): { lines: string[]; spots: Spot[] } {
  const lines = answer.replace(/\r\n?/g, '\n').split('\n'), out: Spot[] = [];
  let fence = '', file: SeenFile | null = files.length === 1 ? files[0] : null;
  const sameBase = new Map<string, number>();
  for (const f of files) sameBase.set(path.basename(f.path), (sameBase.get(path.basename(f.path)) ?? 0) + 1);
  const named = (t: string) => files.filter(f => t.includes(f.path)).sort((a, b) => b.path.length - a.path.length)[0] ?? files.find(f => sameBase.get(path.basename(f.path)) === 1 && new RegExp(`(?:^|[\\s\`/(*])${path.basename(f.path).replace(/[^\w]/g, '\\$&')}(?![\\w])`).test(t)) ?? null;
  lines.forEach((l, at) => {
    const f = /^\s*(`{3,}|~{3,})/.exec(l);
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !l.trim().slice(f[1].length)) fence = ''; return; }
    if (f) { fence = f[1]; return; }
    const h = HEADING.exec(l);
    if (!h) return;
    const text = h[2].replace(/\\/g, '/'), hit = named(text);
    if (hit) file = hit;
    if (!file) return;
    const total = file.text.split('\n').length, short = hit ? new RegExp(`${path.basename(hit.path).replace(/[^\w]/g, '\\$&')}\`?:L?(\\d{1,6})(?:\\s*[–—-]\\s*L?(\\d{1,6}))?`).exec(text) : null;
    const r = short ?? RANGE.exec(text);
    if (!r) return;
    const from = Number(r[1]), to = r[2] ? Number(r[2]) : from;
    if (from < 1 || to < from || from > total) return;
    out.push({ at, level: h[1].length, file, from, to: Math.min(to, total), exact: !short });
  });
  return { lines, spots: out };
}

const small = (b: CodeBlock) => b.kind === 'imports' || b.title === 'comment' || b.title === 'exports' || (b.kind === 'setup' && b.to - b.from < 2);
/** Blocks that no heading of the answer covers. Of an answer in parts only what lies between its own first and last line counts. */
export function missingBlocks(answer: string, files: readonly SeenFile[]): PlannedBlock[] {
  const all = spots(answer, files).spots.filter(s => s.exact), inParts = /^\s*\**Part:?\**:?\s*\d+\s*(?:of|\/)\s*(\d+)/im.exec(answer);
  if (!all.length) return [];
  const whole = !inParts || Number(inParts[1]) < 2;
  return files.flatMap(f => {
    const mine = all.filter(s => s.file === f);
    if (!mine.length) return whole ? splitBlocks(f.path, f.text).filter(b => !small(b)).map(block => ({ file: f.path, block })) : [];
    const lo = whole ? 1 : Math.min(...mine.map(s => s.from)), hi = whole ? Infinity : Math.max(...mine.map(s => s.to));
    return splitBlocks(f.path, f.text).filter(b => {
      if (small(b) || b.from < lo || b.to > hi) return false;
      let n = 0;
      for (let i = b.from; i <= b.to; i++) if (mine.some(s => i >= s.from && i <= s.to)) n++;
      return n * 2 < b.to - b.from + 1;
    }).map(block => ({ file: f.path, block }));
  });
}

/** A review names one line. The reader sees the whole small function around it, or some lines of a long one. */
function around(s: Spot, total: number): [number, number] {
  const b = splitBlocks(s.file.path, s.file.text).find(x => x.from <= s.from && x.to >= s.from);
  return b && b.to - b.from < 30 ? [b.from, b.to] : [Math.max(1, s.from - 5), Math.min(total, s.from + 8)];
}

/** Links to places on somebody's computer say nothing in a report: only their text stays. */
const plainLinks = (l: string) => l.replace(/\[([^\]]+)\]\((?:file|vscode|cci):\/\/[^)]*\)/gi, '$1');

/** The answer of the assistant, with the real code under every heading that names lines. Its own words stay as they are. */
export function weave(answer: string, files: readonly SeenFile[], showMissing = true): string {
  const { lines, spots: at } = spots(answer, files), by = new Map(at.map(s => [s.at, s])), text = new Map(files.map(f => [f, linesOf(f.text)])), out: string[] = [];
  let fence = '';
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], f = /^\s*(`{3,}|~{3,})/.exec(l);
    if (fence) { out.push(l); if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !l.trim().slice(f[1].length)) fence = ''; continue; }
    if (f) { fence = f[1]; out.push(l); continue; }
    out.push(plainLinks(l));
    const s = by.get(i);
    if (!s) continue;
    const code = text.get(s.file)!, [from, to] = s.exact || s.to > s.from ? [s.from, s.to] : around(s, code.length);
    out.push('', numbered(code, from, to, s.file.path), '');
    // The assistant copied the same code: once is enough.
    let k = i + 1;
    while (k < lines.length && !lines[k].trim()) k++;
    const own = /^\s*(`{3,}|~{3,})/.exec(lines[k] ?? '');
    if (own) {
      let end = k + 1;
      while (end < lines.length && !lines[end].trim().startsWith(own[1])) end++;
      const flat = (x: string) => x.replace(/^\s*\d+\s*[|:]\s?/, '').replace(/\s+/g, ''), real = new Set(code.slice(from - 1, to).map(flat)), body = lines.slice(k + 1, end).map(flat).filter(Boolean);
      if (end < lines.length && body.length && body.filter(x => real.has(x)).length >= body.length * 0.8) i = end;
    }
  }
  const gone = showMissing ? missingBlocks(answer, files) : [];
  if (gone.length) {
    out.push('', '## Not explained yet', '', `The AI left out ${gone.length} ${gone.length === 1 ? 'piece' : 'pieces'} of this code. CodeRoof found ${gone.length === 1 ? 'it' : 'them'} by comparing the answer with the files.`, '');
    for (const g of gone.slice(0, 12)) out.push(`#### ${g.file} ${span(g.block)} · ${g.block.title}`, '', numbered(text.get(files.find(f => f.path === g.file)!)!, g.block.from, g.block.to, g.file), '');
    if (gone.length > 12) out.push(...gone.slice(12).map(g => `- ${g.file} ${span(g.block)} · ${g.block.title}`), '');
  }
  return out.join('\n');
}

/** Keeps the code that a new answer talks about. Files saved after the question are left out: their line numbers may not fit any more. */
export function keepSeen(root: string, t: Pick<Turn, 'id' | 'kind' | 'files' | 'timestamp'>): void {
  if (!isFileCodeKind(t.kind) || !t.files?.length || hasSeenCode(root, t.id)) return;
  const files = readSeen(root, t.files, Date.parse(t.timestamp));
  if (files.length) saveSeenCode(root, t.id, files);
}

/** The answer as people should read it: code answers get their code. Everything else is returned as it is. */
export function readable(root: string | undefined, t: Turn): string {
  if (!root || !isFileCodeKind(t.kind) || !t.files?.length) return t.answer;
  const files = readSeenCode(root, t.id) ?? readSeen(root, t.files, Date.parse(t.timestamp));
  return files.length ? weave(t.answer, files, t.kind === 'codeunderstand') : t.answer;
}
