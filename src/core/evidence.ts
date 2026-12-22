// Phase 9 — Code-as-Evidence. 0 AI tokens, no network, nothing leaves the PC.
//
// If the code from an AI answer shows up in a project file that changed after the question was asked, the user
// (or the agent on their behalf) used it — that counts as AGREED. If that code is taken out again within
// 30 minutes, CodeRoof suggests DISAGREED in "To decide" (never automatic).
//
// Only undecided, recent, normal answers are touched: never a decision the user made, never a code-command answer
// (those quote the user's own files), never an answer whose next message already leaned "disagree".

import * as fs from 'fs';
import * as path from 'path';
import { inSkippedDir, isCodeFile, isSecretFile, walkProject } from './codecheck/files';
import { Turn } from './types';

export const EVIDENCE = {
  /** An answer needs at least this many meaningful code lines to be checked. */
  minLines: 3,
  /** Share of the answer's code lines that must be in one file. */
  agreeRatio: 0.6,
  /** Below this share (or file deleted) inside the watch window → "code removed". */
  goneRatio: 0.3,
  /** How long after finding the code a removal still counts. */
  watchMs: 30 * 60_000,
  /** Only answers from the last 24 hours are matched. */
  recentMs: 24 * 3600_000,
  /** Files bigger than this are never read. */
  maxFileBytes: 500 * 1024,
  /** Most files read per check. */
  maxFiles: 200,
};

/** Fence languages that are commands or output, not file content. */
const NOT_FILE_CODE = new Set(['bash', 'sh', 'shell', 'zsh', 'console', 'terminal', 'powershell', 'ps', 'ps1', 'cmd', 'bat',
  'text', 'txt', 'output', 'log', 'plaintext']);

/** Lines too common to prove anything. */
const TRIVIAL = /^(?:[{}()[\];,.:<>/\\\s'"`]*|else|else\s*\{|\}\s*else\s*\{|try\s*\{|\}\s*catch.*\{|finally\s*\{|return;?|break;?|continue;?|pass|end|done|fi|\*\/|\/\*\*?|#|\/\/|<\/\w+>|export default \w+;?|\.\.\.|\/\/\s*\.\.\..*|#\s*\.\.\..*)$/i;

/** One line, compared loosely: no indentation, single spaces. */
export function normalizeLine(line: string): string {
  return line.trim().replace(/\s+/g, ' ');
}

const significant = (l: string) => l.length >= 6 && /[A-Za-z0-9]/.test(l) && !TRIVIAL.test(l);

/** Meaningful code lines from the answer's fenced blocks (deduplicated). `diff` blocks: only added lines. */
export function codeLines(answer: string): string[] {
  const out = new Set<string>();
  const re = /```([\w+#.-]*)[^\n]*\n([\s\S]*?)```/g;
  for (let m = re.exec(answer); m; m = re.exec(answer)) {
    const lang = m[1].toLowerCase();
    if (NOT_FILE_CODE.has(lang)) continue;
    for (let line of m[2].split('\n')) {
      if (lang === 'diff') {
        if (!line.startsWith('+') || line.startsWith('+++')) continue;
        line = line.slice(1);
      }
      const n = normalizeLine(line);
      if (significant(n)) out.add(n);
    }
  }
  return [...out];
}

export function fileLineSet(text: string): Set<string> {
  return new Set(text.split(/\r?\n/).map(normalizeLine).filter(significant));
}

/** A file that may hold an answer's code. `text: null` = the file was deleted. */
export interface CheckedFile { rel: string; mtimeMs: number; text: string | null }

export type EvidenceChange =
  | { id: string; kind: 'found'; file: string; matched: number; total: number }
  | { id: string; kind: 'removed'; file: string; matched: number; total: number };

/** Answers whose code may still turn up in a file (undecided, recent, with enough code). */
export function evidenceCandidates(turns: readonly Turn[], now = Date.now()): Turn[] {
  return turns.filter(t =>
    !t.kind && !t.evidence &&
    (t.status === 'OPEN' || t.status === 'NEEDS_REVIEW') &&
    t.source !== 'manual' && t.source !== 'evidence' &&
    t.suggestion !== 'DISAGREED' &&
    now - Date.parse(t.timestamp) <= EVIDENCE.recentMs &&
    codeLines(t.answer).length >= EVIDENCE.minLines);
}

/** Answers agreed by evidence whose code is still being watched for removal. */
export function watchedEvidence(turns: readonly Turn[], now = Date.now()): Turn[] {
  return turns.filter(t => t.source === 'evidence' && t.status === 'AGREED' && t.evidence && !t.evidence.removedAt &&
    now - Date.parse(t.evidence.at) <= EVIDENCE.watchMs);
}

const sameFile = (a: string, b: string) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

/** Compares answers with the given (recently changed) files. Pure: returns what should change. */
export function findEvidence(turns: readonly Turn[], files: readonly CheckedFile[], now = Date.now()): EvidenceChange[] {
  const changes: EvidenceChange[] = [];
  const sets = new Map<string, Set<string> | null>();
  const setOf = (f: CheckedFile) => {
    if (!sets.has(f.rel)) sets.set(f.rel, f.text === null ? null : fileLineSet(f.text));
    return sets.get(f.rel)!;
  };

  for (const t of evidenceCandidates(turns, now)) {
    const lines = codeLines(t.answer);
    const asked = Date.parse(t.timestamp) - 2000;
    let best: { file: string; matched: number } | null = null;
    for (const f of files) {
      if (f.text === null || f.mtimeMs < asked) continue; // must have changed after the question
      const set = setOf(f)!;
      const matched = lines.filter(l => set.has(l)).length;
      if (!best || matched > best.matched) best = { file: f.rel, matched };
    }
    if (best && best.matched / lines.length >= EVIDENCE.agreeRatio) {
      changes.push({ id: t.id, kind: 'found', file: best.file, matched: best.matched, total: lines.length });
    }
  }

  for (const t of watchedEvidence(turns, now)) {
    const f = files.find(x => sameFile(x.rel, t.evidence!.file));
    if (!f) continue;
    const set = setOf(f);
    const lines = codeLines(t.answer);
    const matched = set ? lines.filter(l => set.has(l)).length : 0;
    if (!set || matched / Math.max(1, lines.length) < EVIDENCE.goneRatio) {
      changes.push({ id: t.id, kind: 'removed', file: t.evidence!.file, matched, total: lines.length });
    }
  }
  return changes;
}

/** Writes the changes to the turns. Returns how many turns changed. */
export function applyEvidence(turns: readonly Turn[], changes: readonly EvidenceChange[], now = new Date()): number {
  const byId = new Map(turns.map(t => [t.id, t]));
  let n = 0;
  for (const c of changes) {
    const t = byId.get(c.id);
    if (!t) continue;
    const iso = now.toISOString();
    if (c.kind === 'found') {
      if (t.source === 'manual' || t.evidence) continue;
      t.evidence = { file: c.file, matched: c.matched, total: c.total, at: iso, awaitingReply: t.source === 'pending', removedAt: null };
      t.status = 'AGREED';
      t.source = 'evidence';
      t.confidence = Math.min(0.99, 0.7 + 0.3 * (c.matched / c.total));
      t.reason = `Its code is in ${c.file} (${c.matched} of ${c.total} lines)`;
      t.suggestion = null;
    } else {
      if (t.source !== 'evidence' || !t.evidence) continue;
      t.evidence.removedAt = iso;
      t.status = 'NEEDS_REVIEW';
      t.suggestion = 'DISAGREED';
      t.confidence = 0.6;
      t.reason = `Its code was taken out of ${c.file} again — did it not work?`;
    }
    t.updatedAt = iso;
    n++;
  }
  return n;
}

/** Files that can hold answer code: code files plus common config files (never secret files). */
const EXTRA_EXT = new Set(['.json', '.yaml', '.yml', '.toml', '.xml', '.gradle', '.sh', '.ps1', '.ini', '.cfg', '.graphql', '.prisma', '.proto']);
export function evidenceFile(rel: string): boolean {
  if (isSecretFile(rel) || inSkippedDir(rel)) return false;
  const base = path.basename(rel).toLowerCase();
  if (base === 'package-lock.json' || base.endsWith('.lock') || base.endsWith('.min.js')) return false;
  return isCodeFile(rel) || EXTRA_EXT.has(path.extname(rel).toLowerCase()) || base === 'dockerfile' || base === 'makefile';
}

/** Reads one project file for matching (null text = deleted; undefined = skip: too big, outside, not code). */
export function readCheckedFile(root: string, rel: string): CheckedFile | undefined {
  const norm = rel.replace(/\\/g, '/');
  if (!evidenceFile(norm)) return undefined;
  const abs = path.resolve(root, norm);
  const back = path.relative(root, abs);
  if (back.startsWith('..') || path.isAbsolute(back)) return undefined;
  try {
    const st = fs.statSync(abs);
    if (!st.isFile() || st.size > EVIDENCE.maxFileBytes) return undefined;
    return { rel: norm, mtimeMs: st.mtimeMs, text: fs.readFileSync(abs, 'utf8') };
  } catch {
    return { rel: norm, mtimeMs: Date.now(), text: null };
  }
}

/** Project files changed since `sinceMs` (newest first, capped), for answers that just arrived. */
export function recentFiles(root: string, sinceMs: number): CheckedFile[] {
  const picked: { rel: string; mtimeMs: number }[] = [];
  for (const rel of walkProject(root, 5000, evidenceFile)) {
    try {
      const st = fs.statSync(path.join(root, rel));
      if (st.mtimeMs >= sinceMs && st.size <= EVIDENCE.maxFileBytes) picked.push({ rel, mtimeMs: st.mtimeMs });
    } catch { /* gone meanwhile */ }
  }
  return picked.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, EVIDENCE.maxFiles)
    .map(p => readCheckedFile(root, p.rel)).filter((f): f is CheckedFile => !!f && f.text !== null);
}

/** One full check for a project: recent answers vs. files changed since the oldest of them. */
export function checkProject(root: string, turns: readonly Turn[], changedRel: readonly string[] = [], now = Date.now()): EvidenceChange[] {
  const cands = evidenceCandidates(turns, now);
  const watched = watchedEvidence(turns, now);
  if (!cands.length && !watched.length) return [];
  const files = new Map<string, CheckedFile>();
  if (cands.length) {
    const since = Math.min(...cands.map(t => Date.parse(t.timestamp))) - 2000;
    for (const f of recentFiles(root, since)) files.set(f.rel.toLowerCase(), f);
  }
  // Files we were told changed (incl. deleted ones) + files under watch.
  for (const rel of [...changedRel, ...watched.map(t => t.evidence!.file)]) {
    const f = readCheckedFile(root, rel);
    if (f) files.set(f.rel.toLowerCase(), f);
  }
  return findEvidence(turns, [...files.values()], now);
}
