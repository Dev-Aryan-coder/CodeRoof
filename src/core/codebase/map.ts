// Phase 13 (Pro) — project map from the scan. 0 AI: folder tree, entry points, who-imports-whom, biggest files.

import * as fs from 'fs';
import * as path from 'path';
import { CodebaseIndex, codebaseDir, IndexedFile } from './scan';

export interface CodebaseMap {
  files: number;
  lines: number;
  languages: [string, number][];
  entryPoints: { path: string; why: string }[];
  /** Files imported by the most other files. */
  mostUsed: { path: string; by: string[] }[];
  biggest: IndexedFile[];
  importedBy: Map<string, string[]>;
  folders: { folder: string; files: number; lines: number }[];
}

const ENTRY_NAME = /^(index|main|app|server|cli|program|application|manage|wsgi|asgi)\.[a-z]+$/i;

function packageEntries(root: string, index: CodebaseIndex): { path: string; why: string }[] {
  const out: { path: string; why: string }[] = [];
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const all = new Set(index.files.map(f => f.path));
    const norm = (p: string) => p.replace(/^\.\//, '');
    if (typeof pkg.main === 'string' && all.has(norm(pkg.main))) out.push({ path: norm(pkg.main), why: 'package.json "main"' });
    for (const [name, script] of Object.entries<string>(pkg.scripts ?? {})) {
      const m = String(script).match(/\b(?:node|ts-node|tsx|nodemon)\s+([\w./-]+\.[cm]?[jt]s)\b/);
      if (m && all.has(norm(m[1]))) out.push({ path: norm(m[1]), why: `npm run ${name}` });
    }
  } catch { /* no package.json */ }
  return out;
}

export function buildMap(root: string, index: CodebaseIndex): CodebaseMap {
  const files = index.files;
  const importedBy = new Map<string, string[]>();
  for (const f of files) for (const u of f.uses) importedBy.set(u, [...(importedBy.get(u) ?? []), f.path]);

  const langs = new Map<string, number>();
  for (const f of files) langs.set(f.language, (langs.get(f.language) ?? 0) + 1);

  const entries = new Map<string, string>();
  for (const e of packageEntries(root, index)) if (!entries.has(e.path)) entries.set(e.path, e.why);
  for (const f of files) {
    if (f.test || entries.has(f.path)) continue;
    if (f.main) entries.set(f.path, 'has a main function');
    else if (ENTRY_NAME.test(path.posix.basename(f.path)) && f.path.split('/').length <= 3 && f.uses.length) entries.set(f.path, 'starts the app (name and place)');
  }
  // Roots of the import graph: import others, imported by nobody.
  for (const f of files) {
    if (entries.size >= 8) break;
    if (!f.test && f.uses.length >= 2 && !importedBy.has(f.path) && !entries.has(f.path)) entries.set(f.path, 'imports others, nothing imports it');
  }

  const folders = new Map<string, { files: number; lines: number }>();
  for (const f of files) {
    const d = path.posix.dirname(f.path);
    const cur = folders.get(d) ?? { files: 0, lines: 0 };
    folders.set(d, { files: cur.files + 1, lines: cur.lines + f.lines });
  }

  return {
    files: files.length,
    lines: files.reduce((n, f) => n + f.lines, 0),
    languages: [...langs.entries()].sort((a, b) => b[1] - a[1]),
    entryPoints: [...entries.entries()].slice(0, 8).map(([p, why]) => ({ path: p, why })),
    mostUsed: [...importedBy.entries()].map(([p, by]) => ({ path: p, by })).sort((a, b) => b.by.length - a.by.length).slice(0, 10),
    biggest: [...files].sort((a, b) => b.lines - a.lines).slice(0, 10),
    importedBy,
    folders: [...folders.entries()].map(([folder, v]) => ({ folder, ...v })).sort((a, b) => a.folder.localeCompare(b.folder)),
  };
}

/** Folder tree with file counts — big trees are cut to the top 3 levels. */
function treeLines(m: CodebaseMap, project: string): string[] {
  const lines = [`${project}/`];
  const shown = m.folders.filter(f => f.folder === '.' || f.folder.split('/').length <= 3).slice(0, 60);
  for (const f of shown) {
    if (f.folder === '.') { lines.push(`├─ (top level) — ${f.files} file${f.files === 1 ? '' : 's'}`); continue; }
    const depth = f.folder.split('/').length;
    lines.push(`${'│  '.repeat(depth - 1)}├─ ${path.posix.basename(f.folder)}/ — ${f.files} file${f.files === 1 ? '' : 's'}, ${f.lines} lines`);
  }
  if (m.folders.length > shown.length) lines.push(`… ${m.folders.length - shown.length} more folders`);
  return lines;
}

export function renderMap(m: CodebaseMap, index: CodebaseIndex): string {
  const out = [
    `**${m.files} code files · ${m.lines.toLocaleString('en')} lines** · ${m.languages.map(([l, n]) => `${l} ${n}`).join(' · ')}`,
    '',
    '### Folders',
    '```text', ...treeLines(m, index.project), '```',
    '',
    '### Where it starts',
    ...(m.entryPoints.length ? m.entryPoints.map(e => `- \`${e.path}\` — ${e.why}`) : ['- No clear entry point found.']),
    '',
    '### Most used files',
    ...(m.mostUsed.length ? m.mostUsed.map(u => `- \`${u.path}\` — used by ${u.by.length} file${u.by.length === 1 ? '' : 's'}`) : ['- No file imports another one.']),
    '',
    '### Biggest files',
    ...m.biggest.map(f => `- \`${f.path}\` — ${f.lines} lines`),
  ];
  const edges = index.files.filter(f => f.uses.length).slice(0, 40);
  if (edges.length) out.push('', '### Who uses whom', ...edges.map(f => `- \`${f.path}\` → ${f.uses.map(u => `\`${u}\``).join(', ')}`));
  if (index.files.length > 40 && edges.length === 40) out.push('- …');
  return out.join('\n');
}

/** Writes .coderoof/codebase/codebase-map.md and returns its path. */
export function writeMap(root: string, index: CodebaseIndex, m = buildMap(root, index)): string {
  const file = path.join(codebaseDir(root), 'codebase-map.md');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `# Codebase map — ${index.project}\n\n_CodeRoof Pro · made locally from a scan, 0 AI tokens · ${new Date(index.generatedAt).toLocaleString()}_\n\n${renderMap(m, index)}\n`);
  return file;
}
