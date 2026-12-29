// Cuts a file into the pieces that a person reads one after another: imports, settings, each function, each address, each class.
// Every line with code belongs to exactly one block, so that an explanation can be checked for gaps. 0 AI.

import * as path from 'path';
import { functionName, stripNoise } from './metrics';

export interface CodeBlock { from: number; to: number; /** What stands there, for the heading. */ title: string; kind: 'imports' | 'function' | 'route' | 'class' | 'part' | 'setup' | 'markup' }

/** Longer pieces are cut into parts, because nobody can follow 100 lines at once. */
const LONG = 45, SMALL = 14;
const PY = new Set(['.py', '.pyi']), MARKUP = new Set(['.html', '.htm', '.css', '.scss', '.vue', '.svelte', '.xml', '.sql', '.md', '.json', '.yml', '.yaml']);

const IMPORT = /^\s*(?:import\b|from\s+[\w.]+\s+import\b|using\s+[\w.]+\s*;|#include\b|package\s+[\w.]+|use\s+[\w:{}, *]+;|(?:const|let|var)\s+[\w${},: ]+\s*=\s*require\s*\()/;
const ROUTE = /\b(?:\w+)\.(get|post|put|patch|delete|use|all)\s*\(\s*(["'`])([^"'`]+)\2/i;
const CLASS = /^\s*(?:(?:export|default|public|private|protected|internal|abstract|final|static|sealed|data|open)\s+)*(class|interface|enum|struct|trait|object|impl|type|record)\s+([A-Za-z_$][\w$]*)/;

function titleOf(lines: string[], raw: string[]): { title: string; kind: CodeBlock['kind'] } {
  const code = lines.filter(l => l.trim()), first = code[0] ?? '';
  if (code.length && code.every(l => IMPORT.test(l) || /^\s*[\w${},* ]*[,})]?\s*(?:from\s*["'`]+;?)?$/.test(l)) && code.some(l => IMPORT.test(l))) return { title: 'imports', kind: 'imports' };
  if (/^\s*import\s*\($/.test(first)) return { title: 'imports', kind: 'imports' }; // Go
  const pyName = lines.map(l => /^\s*(?:async\s+)?def\s+(\w+)\s*\(/.exec(l)).find(Boolean)?.[1];
  // Texts are blanked in `lines`, so the address comes from the raw code.
  for (const l of raw) { const r = ROUTE.exec(l); if (r && !/^\s*(?:\/\/|#|\*)/.test(l)) return r[1].toLowerCase() === 'use' ? { title: `${r[0].split('(')[0]}('${r[3]}')`, kind: 'route' } : { title: `${r[1].toUpperCase()} ${r[3]}${pyName ? ` · ${pyName}()` : ''}`, kind: 'route' }; if (l.trim() && !/^\s*(?:\/\/|#|\*|\/\*|@)/.test(l)) break; }
  const deco = raw.map(l => /^\s*@[\w.]*?(Get|Post|Put|Patch|Delete|Request|get|post|put|patch|delete|route)(?:Mapping)?\s*\(\s*(?:value\s*=\s*)?["'`]([^"'`]*)["'`]/.exec(l)).find(Boolean);
  const cls = lines.map(l => CLASS.exec(l)).find(Boolean), py = lines.map(l => /^\s*(?:async\s+)?def\s+(\w+)\s*\(/.exec(l) ?? /^\s*(class)\s+(\w+)/.exec(l)).find(Boolean);
  const named = /^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=]+)?=\s*(?:async\s+)?function\b/.exec(first)?.[1] // const x = function (…)
    ?? lines.slice(0, 6).map(l => /^\s*(?:(?:public|private|protected|static|async|override)\s+)*([A-Za-z_$][\w$]*)\s*\(\s*$/.exec(l)?.[1]).find(n => n && !/^(?:if|for|while|switch|return|await|throw|new|super|catch)$/.test(n)); // the inputs stand in the next lines
  if (/^if\s+__name__\s*==/.test(first)) return { title: 'start of the program', kind: 'function' };
  // `if (x): run()` or `run();` only calls a function. It does not make one.
  const calls = /^\s*(?:if|elif|else|for|while|with|try|switch)\b/.test(first) || (code.length === 1 && /^\s*[\w$.]+\([^{]*\)\s*;?\s*$/.test(first));
  const fn = calls ? null : named ?? lines.map(l => (/^\s*@/.test(l) ? null : functionName(l))).find(Boolean);
  if (deco) return { title: `${/request|route/i.test(deco[1]) ? '' : deco[1].toUpperCase() + ' '}${deco[2] || '/'}${py?.[1] && py[1] !== 'class' ? ` · ${py[1]}()` : fn ? ` · ${fn}()` : ''}`.trim(), kind: 'route' };
  if (cls && lines.findIndex(l => CLASS.test(l)) <= Math.max(0, lines.findIndex(l => functionName(l)) === -1 ? 1e9 : lines.findIndex(l => functionName(l)))) return { title: `${cls[1]} ${cls[2]}`, kind: 'class' };
  if (py) return py[1] === 'class' ? { title: `class ${py[2]}`, kind: 'class' } : { title: `${py[1]}()`, kind: 'function' };
  if (fn) return { title: `${fn}()`, kind: 'function' };
  if (/\bmodule\.exports\b|^\s*export\s+(?:default\s+\w+\s*;|\{)/.test(first)) return { title: 'exports', kind: 'setup' };
  const v = /^\s*(?:export\s+)?(?:(?:public|private|protected|static|final|readonly)\s+)*(?:const|let|var|val|[A-Z][\w<>[\]]*)\s+([\w$]+)\s*[:=]/.exec(first) ?? /^\s*([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)/.exec(first);
  if (v) return { title: v[1], kind: 'setup' };
  const call = /^\s*(?:await\s+)?([\w$.]+)\s*\(/.exec(first);
  const branch = /^\s*(if|for|while|try|with|switch)\b\s*(.{0,50})/.exec(raw.find(l => l.trim() && !/^\s*(?:\/\/|#|\*|\/\*)/.test(l)) ?? '');
  return { title: call && !branch ? `${call[1]}(…)` : branch ? `${branch[1]} ${branch[2].replace(/[\s:{]+$/, '')}` : 'setup', kind: 'setup' };
}

/** Where top-level pieces of [from, to] end, counted with brackets. Comments and decorators above belong to the piece below. */
function pieces(code: string[], from: number, to: number, python: boolean): [number, number][] {
  const out: [number, number][] = [];
  let start = -1, depth = 0;
  const indent = (l: string) => l.length - l.trimStart().length;
  if (python) {
    const lines = code.slice(from, to + 1), base = Math.min(...lines.filter(l => l.trim()).map(indent), 1e9);
    let open = 0;
    for (let i = from; i <= to; i++) {
      const l = code[i], starts = l.trim() && indent(l) === base && open <= 0 && !/^\s*(?:elif|else|except|finally)\b|^\s*[)\]}]/.test(l);
      if (starts) {
        const decorated = start >= 0 && out.length + 1 && code.slice(start, i).filter(x => x.trim()).every(x => /^\s*@/.test(x) || (indent(x) > base || /^\s*[)\]}]+\s*$/.test(x)) && /^\s*@/.test(code[start]));
        if (start >= 0 && !decorated) out.push([start, i - 1]);
        if (!decorated) start = i;
      }
      for (const c of l) { if ('([{'.includes(c)) open++; else if (')]}'.includes(c)) open--; }
    }
    if (start >= 0) out.push([start, to]);
    return out;
  }
  for (let i = from; i <= to; i++) {
    const l = code[i];
    if (!l.trim() && depth <= 0) continue;
    if (start < 0) start = i;
    for (const c of l) { if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--; }
    // Java and C# put the bracket on the next line, chains go on with a dot, and decorators belong to what follows.
    const next = code.slice(i + 1, to + 1).find(x => x.trim()) ?? '';
    const decorator = /^\s*@[\w.]+\s*\(/.test(code[start]) && /^\s*[)\]}]*\)\s*$/.test(l); // @Component({ … }) over several lines
    if (depth <= 0 && !decorator && !/^\s*(?:[{.?:&|+]|else\b|catch\b|finally\b|=>)/.test(next) && !/^\s*(?:@[\w.]+(?:\(.*\))?|\[[\w(). "=,]+\]|#\[.*\])\s*$/.test(l) && !/[=,(+&|?:]\s*$/.test(l)) { out.push([start, i]); start = -1; depth = 0; }
  }
  if (start >= 0) out.push([start, to]);
  return out;
}

export function splitBlocks(rel: string, src: string): CodeBlock[] {
  const ext = path.extname(rel).toLowerCase(), python = PY.has(ext), raw = src.replace(/\r\n?/g, '\n').split('\n');
  const has = (i: number) => !!raw[i]?.trim();
  if (MARKUP.has(ext)) { // no functions to find: pieces of readable length, cut at empty lines
    const out: CodeBlock[] = [];
    for (let i = 0; i < raw.length;) {
      while (i < raw.length && !has(i)) i++;
      if (i >= raw.length) break;
      let end = Math.min(raw.length - 1, i + 24);
      for (let k = end; k > i + 8; k--) if (!has(k)) { end = k; break; }
      const from = i; i = end + 1; while (!has(end)) end--;
      out.push({ from: from + 1, to: end + 1, title: raw[from].trim().slice(0, 50), kind: 'markup' });
    }
    return out;
  }
  const code = stripNoise(src.replace(/\r\n?/g, '\n'), python);
  /** Comments right above a piece belong to it. */
  const up = (i: number, floor: number) => { while (i - 1 >= floor && has(i - 1) && !code[i - 1].trim()) i--; return i; };
  const out: CodeBlock[] = [];
  const cut = (from: number, to: number, name?: string) => {
    let floor = from;
    const list = pieces(code, from, to, python).map(([a, b]) => { const s = up(a, floor); let e = b; while (e > s && !has(e)) e--; floor = e + 1; return [s, e] as [number, number]; });
    let small: CodeBlock | null = null;
    for (const [a, b] of list) {
      const t = titleOf(code.slice(a, b + 1), raw.slice(a, b + 1)), size = b - a + 1;
      if (size > LONG && (t.kind === 'class' || t.kind === 'function' || t.kind === 'route')) { small = null; long(a, b, name ? `${name} · ${t.title}` : t.title, t.kind); continue; }
      const block: CodeBlock = { from: a + 1, to: b + 1, title: name ? `${name} · ${t.title}` : t.title, kind: t.kind };
      // Small lines of the same kind stand together: all imports, or a few settings.
      const quiet = t.kind === 'imports' || t.kind === 'setup';
      if (quiet && small && small.kind === t.kind && block.to - small.from < (t.kind === 'imports' ? LONG : SMALL)) { small.to = block.to; if (t.kind === 'setup' && small.title.split(', ').length < 4) { if (!small.title.split(', ').includes(t.title)) small.title += `, ${t.title}`; } continue; }
      out.push(block); small = quiet ? block : null;
    }
  };
  /** A long class: its head, then every method. A long function: parts at its own inner steps. */
  const long = (a: number, b: number, title: string, kind: CodeBlock['kind']) => {
    let head = a;
    if (python) { while (head < b && !/:\s*$/.test(code[head])) head++; } else while (head < b && !/\{\s*$/.test(code[head])) head++;
    const end = python ? b : b - (/^\s*[)\]}]+[;,)]*\s*$/.test(code[b]) ? 1 : 0);
    if (head >= end) { out.push({ from: a + 1, to: b + 1, title, kind }); return; }
    if (kind === 'class') {
      out.push({ from: a + 1, to: head + 1, title, kind });
      cut(head + 1, end, title.replace(/^\w+ /, ''));
      return;
    }
    const inner = pieces(code, head + 1, end, python), parts: [number, number][] = [];
    for (const [x, y] of inner) { const last = parts[parts.length - 1]; if (last && y - last[0] < 30) last[1] = y; else parts.push([x, y]); }
    if (parts.length < 2) { out.push({ from: a + 1, to: b + 1, title, kind }); return; }
    parts[0][0] = a; parts[parts.length - 1][1] = b;
    parts.forEach(([x, y], i) => { const s = i ? up(x, parts[i - 1][1] + 1) : x; let e = y; while (e > s && !has(e)) e--; out.push({ from: s + 1, to: e + 1, title: `${title}, part ${i + 1} of ${parts.length}`, kind: 'part' }); });
  };
  cut(0, raw.length - 1);
  // Nothing may fall between two blocks: comments at the start or end, or a closing bracket.
  const sorted = out.sort((x, y) => x.from - y.from), full: CodeBlock[] = [];
  let next = 1;
  const gap = (from: number, to: number) => {
    while (from <= to && !has(from - 1)) from++;
    while (to >= from && !has(to - 1)) to--;
    if (from > to) return;
    const last = full[full.length - 1];
    if (last && !code.slice(from - 1, to).some(l => /[\w$]/.test(l))) { last.to = to; return; }
    full.push({ from, to, title: code.slice(from - 1, to).some(l => l.trim()) ? 'setup' : 'comment', kind: 'setup' });
  };
  for (const b of sorted) { gap(next, b.from - 1); full.push(b); next = b.to + 1; }
  gap(next, raw.length);
  return full;
}
