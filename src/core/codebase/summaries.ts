// Phase 13 (Pro) — per-file summaries written by the IDE's AI in /codebase-understand chats.
// CodeRoof reads them out of the recorded answers ("### path" sections), stores them with the file's hash in
// .coderoof/codebase/summaries.json, and only asks for files that are new, changed, or whose summary was disagreed.
// Unchanged files are never analysed twice.

import * as fs from 'fs';
import * as path from 'path';
import { blocksText } from '../explain';
import { Turn } from '../types';
import { buildMap, CodebaseMap, renderMap } from './map';
import { CODEBASE, CodebaseIndex, codebaseDir, IndexedFile } from './scan';

export interface SummaryEntry {
  /** File hash when the summary was written; null = the file changed while/after it was written. */
  hash: string | null;
  summary: string;
  turnId: string;
  at: string;
}
export interface SummaryCache { version: 1; files: Record<string, SummaryEntry>; absorbed: string[] }

const cacheFile = (root: string) => path.join(codebaseDir(root), 'summaries.json');
const GRACE_MS = 2 * 60_000;

export function readSummaries(root: string): SummaryCache {
  try {
    const c = JSON.parse(fs.readFileSync(cacheFile(root), 'utf8')) as SummaryCache;
    return { version: 1, files: c.files ?? {}, absorbed: c.absorbed ?? [] };
  } catch {
    return { version: 1, files: {}, absorbed: [] };
  }
}

function writeSummaries(root: string, c: SummaryCache): void {
  fs.mkdirSync(codebaseDir(root), { recursive: true });
  fs.writeFileSync(cacheFile(root), JSON.stringify(c, null, 1));
}

const cleanPath = (s: string) => s.replace(/[`*]/g, '').replace(/\s+[—–-]\s+.*$/, '').replace(/^\.\//, '').replace(/\\/g, '/').trim();

/** "### src/app.js" sections of an answer → { path, text }. The next heading of level 1–3 ends a section. */
export function parseSummaries(answer: string): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  let cur: { path: string; lines: string[] } | null = null;
  const flush = () => {
    if (cur) {
      const text = cur.lines.join('\n').trim();
      if (text) out.push({ path: cur.path, text });
    }
    cur = null;
  };
  for (const line of answer.replace(/\r\n/g, '\n').split('\n')) {
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h && !(cur && h[1].length > 3)) { // #### is a piece of code inside the file's section
      flush();
      if (h[1].length === 3) cur = { path: cleanPath(h[2]), lines: [] };
      continue;
    }
    if (cur) (cur as { lines: string[] }).lines.push(line);
  }
  flush();
  return out;
}

export const isUnderstandTurn = (t: Turn) => t.kind === 'codebase-understand';

/**
 * Reads summaries from /codebase-understand answers not read before. A summary keeps the file's hash only when the
 * file did not change after the answer (else it will be asked for again). Newer answers win.
 */
export function absorbSummaries(root: string, turns: readonly Turn[], index: CodebaseIndex): SummaryCache {
  const cache = readSummaries(root);
  const byPath = new Map(index.files.map(f => [f.path.toLowerCase(), f]));
  const done = new Set(cache.absorbed);
  const fresh = turns.filter(t => isUnderstandTurn(t) && !done.has(t.id)).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  if (!fresh.length) return cache;
  for (const t of fresh) {
    const answeredAt = Date.parse(t.capturedAt || t.timestamp);
    for (const s of parseSummaries(t.answer)) {
      const f = byPath.get(s.path.toLowerCase());
      if (!f) continue;
      const unchanged = f.mtimeMs <= answeredAt + GRACE_MS;
      cache.files[f.path] = { hash: unchanged ? f.hash : null, summary: s.text, turnId: t.id, at: t.capturedAt || t.timestamp };
    }
    cache.absorbed.push(t.id);
  }
  writeSummaries(root, cache);
  return cache;
}

/** A file summary's status: the user's ✓/✗ for that file, else the status of the whole answer. */
export function fileStatus(t: Turn, file: string): Turn['status'] {
  return t.fileVerdicts?.[file] ?? t.status;
}

/** Sets (or clears, with null) the ✓/✗ of one file summary. Only files the answer summarised. Returns false if not. */
export function setFileVerdict(t: Turn, file: string, verdict: 'AGREED' | 'DISAGREED' | null, now = new Date()): boolean {
  if (!isUnderstandTurn(t) || !parseSummaries(t.answer).some(s => s.path === file)) return false;
  const v = { ...(t.fileVerdicts ?? {}) };
  if (verdict) v[file] = verdict; else delete v[file];
  t.fileVerdicts = Object.keys(v).length ? v : null;
  t.updatedAt = now.toISOString();
  return true;
}

export type SummaryState = 'current' | 'changed' | 'disagreed' | 'missing';

export function summaryState(f: IndexedFile, cache: SummaryCache, turnsById: ReadonlyMap<string, Turn>): SummaryState {
  const e = cache.files[f.path];
  if (!e) return 'missing';
  const t = turnsById.get(e.turnId);
  if (!t || fileStatus(t, f.path) === 'DISAGREED') return 'disagreed';
  return e.hash === f.hash ? 'current' : 'changed';
}

/** Files that still need a summary — entry points and most-used files first. Test files are skipped. */
export function pendingFiles(index: CodebaseIndex, cache: SummaryCache, turns: readonly Turn[], map: CodebaseMap): IndexedFile[] {
  const byId = new Map(turns.map(t => [t.id, t]));
  const rank = new Map<string, number>();
  map.entryPoints.forEach((e, i) => rank.set(e.path, i));
  map.mostUsed.forEach((u, i) => { if (!rank.has(u.path)) rank.set(u.path, 100 + i); });
  return index.files
    .filter(f => !f.test && summaryState(f, cache, byId) !== 'current')
    .sort((a, b) => (rank.get(a.path) ?? 1000) - (rank.get(b.path) ?? 1000) || a.path.localeCompare(b.path));
}

/** CLI output for /codebase-understand: map + the next batch of files to summarise. */
export function renderUnderstand(root: string, index: CodebaseIndex, turns: readonly Turn[]): string {
  const map = buildMap(root, index);
  const cache = absorbSummaries(root, turns, index);
  const pending = pendingFiles(index, cache, turns, map);
  const sources = index.files.filter(f => !f.test).length;
  // As many files as one good answer can explain: counted in lines, not only in files.
  let size = 0, n = 0;
  while (n < pending.length && n < CODEBASE.batch && (n === 0 || size + pending[n].lines <= CODEBASE.batchLines)) size += pending[n++].lines;
  const batch = pending.slice(0, n);
  const out = [
    `# CodeRoof Pro — codebase understand`,
    '',
    `**Summaries:** ${sources - pending.length} of ${sources} files up to date · ${pending.length} need one (new, changed or disagreed)` +
      (pending.length ? ` · this batch: ${batch.length}.` : '.'),
    `**Engine:** your IDE's AI (your own quota) — or the editor command *CodeRoof: Explain Files with My AI* (your Antigravity or your own API key, without a chat). Unchanged files are never analysed twice.`,
    `**Skipped by the scan:** ${index.skipped.secret} secret file(s) (never read), ${index.skipped.binary} binary, ${index.skipped.tooBig} over 200 KB.`,
    '',
    '## Project map (0 AI)',
    '',
    renderMap(map, index),
    '',
  ];
  if (!batch.length) {
    out.push('## This batch', '', `- nothing to analyse — all ${sources} files have an up-to-date summary (0 AI tokens). Run /codebase-report-pdf for the Codebase Guide.`);
    return out.join('\n');
  }
  out.push('## This batch — explain these files', '', '| File | Lines | Exports | Uses | Used by | Why |', '|---|---|---|---|---|---|');
  for (const f of batch) {
    const st = summaryState(f, cache, new Map(turns.map(t => [t.id, t])));
    const by = map.importedBy.get(f.path) ?? [];
    out.push(`| \`${f.path}\` | ${f.lines} | ${f.exports.slice(0, 5).join(', ') || '–'} | ${f.uses.length} | ${by.length} | ${st === 'missing' ? 'new' : st} |`);
  }
  if (pending.length > batch.length) out.push('', `${pending.length - batch.length} more file(s) after this batch — run /codebase-understand again.`);
  out.push('', '## The code of this batch, in blocks', '', ...batch.flatMap(f => [blocksText(root, f.path, CODEBASE.batchLines), '']));
  return out.join('\n');
}
