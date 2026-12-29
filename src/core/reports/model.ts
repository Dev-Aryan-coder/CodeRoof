// What goes into a report.
//  - Main report: only current AGREED answers, verbatim. Everything else is at most a title in the appendix.
//  - Code Report: an OVERALL report of the code discussed — every /codeunderstand, /codereview, /codetest, /codereport
//    answer, verbatim, each with its status (Agreed / Open / To decide). Only answers you said were wrong
//    (Disagreed) or that were replaced are left out (titles only).

import { countByStatus, isChatter, StatusCounts } from '../ledgerOps';
import { CodeKind, isFileCodeKind, Turn, TurnStatus } from '../types';

/** 'main' = normal chat answers; 'code' = /codereview, /codeunderstand, /codetest, /codereport answers. */
export type ReportVariant = 'main' | 'code' | 'codebase';

const KIND_LABEL: Record<CodeKind, string> = {
  codereview: 'Review', codeunderstand: 'Explanation', codetest: 'Test check', codereport: 'Overview',
  'codebase-understand': 'Codebase summaries', 'codebase-review': 'Codebase review', 'codebase-test': 'Codebase test gaps', 'codebase-security': 'Codebase security',
};

export interface ReportItem {
  prompt: string;
  answer: string;   // verbatim
  timestamp: string;
  model: string | null;
  note: string | null;
  /** Code Report only: the answer's status, shown as a badge. */
  status?: TurnStatus;
  /** Code Report only: the files the answer was about. */
  files?: string[];
  /** Code Report only: files edited AFTER this answer (it may describe older code). */
  changedFiles?: string[];
  /** Codebase Guide: no date / model line under the title (pages CodeRoof computed itself). */
  hideMeta?: boolean;
  /** Code Report only: files that no longer exist. */
  deletedFiles?: string[];
}

export interface ReportSection { topic: string; items: ReportItem[] }

export interface ReportModel {
  variant: ReportVariant;
  /** "CodeRoof Report" or "CodeRoof Code Report". */
  title: string;
  /** Main report only: code answers that live in the Code Report instead. */
  codeCount: number;
  /** One line under the counts saying what is (and isn't) in this report. */
  intro: string;
  /** Shown when the body is empty. */
  emptyText: string;
  /** Answers printed in full. */
  itemCount: number;
  projectName: string;
  generatedAt: string;
  from: string | null;
  to: string | null;
  counts: StatusCounts;
  agreedCount: number;
  tokens: { input: number; output: number };
  sections: ReportSection[];
  /** Titles only — these answers are NOT in the report body. */
  openTitles: string[];
  reviewTitles: string[];
  /** Decisions that were later replaced by a newer one — titles only ("Decision history"). */
  supersededTitles: string[];
  /** Code Report only: answers you disagreed with — left out, titles only. */
  rejectedTitles: string[];
  /** Code Report only: older answers to the same command on the same files — a newer one is in the report. */
  olderTitles: string[];
}

/** Reads a project file's last-modified time (ms), or null if it doesn't exist. Not given = no "changed" check. */
export type FileModified = (relPath: string) => number | null;

/** Grace period: edits within 2 minutes of the answer count as part of it (e.g. the AI saved the file). */
const CHANGE_GRACE_MS = 2 * 60_000;

/** Same command on the same files = the same question asked again. No files → the prompt decides. */
export function codeAnswerKey(t: Turn): string {
  const files = [...(t.files ?? [])].map(f => f.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()).sort().join('|');
  const part = t.kind === 'codeunderstand' ? /\bpart\s*(\d+)/i.exec(t.prompt)?.[1] ?? '1' : ''; // part 2 does not replace part 1
  return `${t.kind}|${part}|${files || t.prompt.trim().replace(/\s+/g, ' ').toLowerCase()}`;
}

/**
 * Code answers that belong in the Code Report: agreed / open / to decide, and only the NEWEST per command + files
 * (asking /codeunderstand src/app.js three times keeps the last explanation; the older two become titles).
 */
export function splitCodeAnswers(turns: readonly Turn[]): { current: Turn[]; older: Turn[] } {
  const candidates = [...turns].filter(t => isFileCodeKind(t.kind) && CODE_BODY.has(t.status)).sort(byTime);
  const newest = new Map<string, Turn>();
  for (const t of candidates) newest.set(codeAnswerKey(t), t);
  const keep = new Set(newest.values());
  return { current: candidates.filter(t => keep.has(t)), older: candidates.filter(t => !keep.has(t)) };
}

/** Which of the answer's files changed after it was written, or were deleted. */
export function staleFiles(t: Turn, fileModified: FileModified): { changed: string[]; deleted: string[] } {
  const answeredAt = Date.parse(t.capturedAt || t.timestamp) + CHANGE_GRACE_MS;
  const changed: string[] = [], deleted: string[] = [];
  for (const f of t.files ?? []) {
    const m = fileModified(f);
    if (m === null) deleted.push(f);
    else if (m > answeredAt) changed.push(f);
  }
  return { changed, deleted };
}

export function topicLabel(topic: string | null): string {
  if (!topic) return 'General';
  return topic.split(/[-_\s]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
}

const byTime = (a: Turn, b: Turn) => a.timestamp.localeCompare(b.timestamp) || a.stepIndex - b.stepIndex;

/**
 * Makes text safe for every report format: removes control characters (Word refuses files that contain them)
 * and broken surrogate halves (from badly encoded transcripts). Tabs and newlines are kept.
 */
export function safeText(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF]/g, '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
}

function safeTurn(t: Turn): Turn {
  return {
    ...t,
    prompt: safeText(t.prompt ?? ''),
    answer: safeText(t.answer ?? ''),
    ...(t.note ? { note: safeText(t.note) } : {}),
  };
}

export function buildReportModel(
  rawTurns: readonly Turn[], projectName: string, now = new Date(), variant: ReportVariant = 'main',
  opts: { fileModified?: FileModified; /** The answer with its code next to it. */ readable?: (t: Turn) => string } = {},
): ReportModel {
  const allTurns = rawTurns.map(safeTurn);
  projectName = safeText(projectName);
  // Codebase (Pro) answers live in the Codebase Guide — in neither of these two reports.
  const isCode = (t: Turn) => isFileCodeKind(t.kind);
  const turns = allTurns.filter(t => (variant === 'code' ? isCode(t) : !t.kind));
  const sorted = [...turns].sort(byTime);
  const agreed = sorted.filter(t => t.status === 'AGREED');
  const code = variant === 'code';
  // Main: agreed only. Code: everything discussed except what you rejected or replaced — newest per file + command.
  const split = code ? splitCodeAnswers(sorted) : { current: agreed, older: [] as Turn[] };
  const body = split.current;

  // Main: grouped by topic. Code: grouped by file (first file the command was about).
  // Sections are ordered by their first answer.
  const staleOf = (t: Turn) => {
    if (!opts.fileModified) return {};
    const st = staleFiles(t, opts.fileModified);
    return { changedFiles: st.changed, deletedFiles: st.deleted };
  };
  const sections = new Map<string, ReportItem[]>();
  for (const t of body) {
    const key = code ? (t.files?.[0] ?? 'Changed files') : topicLabel(t.topic);
    if (!sections.has(key)) sections.set(key, []);
    const label = code && t.kind ? `${KIND_LABEL[t.kind]}: ` : '';
    sections.get(key)!.push({
      prompt: label + t.prompt, answer: code && opts.readable ? safeText(opts.readable(t)) : t.answer, timestamp: t.timestamp, model: t.model, note: t.note,
      ...(code ? { status: t.status, files: t.files ?? [], ...staleOf(t) } : {}),
    });
  }

  return {
    variant,
    title: variant === 'code' ? 'CodeRoof Code Report' : 'CodeRoof Report',
    codeCount: code ? 0 : splitCodeAnswers(allTurns).current.length,
    intro: code
      ? 'Every code explanation, review and test check from your chats, word-for-word as the AI wrote them, with its status. The numbered code comes from your files, not from the AI. Answers you disagreed with are left out. Built with 0 AI tokens.'
      : 'Only answers you agreed with are included, word-for-word as the AI wrote them. This report was built with 0 AI tokens.',
    emptyText: code
      ? 'No code answers yet. Run /codeunderstand, /codereview or /codetest in the chat and export again.'
      : 'No agreed answers yet. Mark answers with Agree in CodeRoof and export again.',
    itemCount: body.length,
    projectName,
    generatedAt: now.toISOString(),
    from: sorted[0]?.timestamp ?? null,
    to: sorted.at(-1)?.timestamp ?? null,
    // Code Report: older copies of a re-asked answer don't count (the box matches what is printed).
    counts: countByStatus(code ? turns.filter(t => !split.older.includes(t)) : turns),
    agreedCount: body.filter(t => t.status === 'AGREED').length,
    tokens: {
      input: turns.reduce((s, t) => s + t.inputTokens, 0),
      output: turns.reduce((s, t) => s + t.outputTokens, 0),
    },
    sections: [...sections].map(([topic, items]) => ({ topic, items })),
    // Small talk ("hi", "thanks") is noise — never listed in the appendix.
    // (In the Code Report open / to-decide answers are in the body, so these lists are empty.)
    openTitles: code ? [] : sorted.filter(t => t.status === 'OPEN' && !isChatter(t)).map(t => t.prompt),
    reviewTitles: code ? [] : sorted.filter(t => t.status === 'NEEDS_REVIEW' && !isChatter(t)).map(t => t.prompt),
    supersededTitles: sorted.filter(t => t.status === 'SUPERSEDED').map(t => t.prompt),
    rejectedTitles: code ? sorted.filter(t => t.status === 'DISAGREED').map(t => t.prompt) : [],
    olderTitles: split.older.map(t => `${t.prompt} (${new Date(t.timestamp).toLocaleDateString()})`),
  };
}

/** Code Report: answers in the body, shown with their status. */
const CODE_BODY = new Set<TurnStatus>(['AGREED', 'OPEN', 'NEEDS_REVIEW']);

/** Status badge text for Code Report answers. */
export const STATUS_BADGE: Partial<Record<TurnStatus, string>> = {
  AGREED: 'Agreed', OPEN: 'Open — not decided yet', NEEDS_REVIEW: 'To decide',
};

/** "src/app.js changed after this answer — it may describe older code." (null = up to date) */
export function staleWarning(it: ReportItem): string | null {
  const parts: string[] = [];
  if (it.changedFiles?.length) parts.push(`${it.changedFiles.join(', ')} changed after this answer — it may describe older code.`);
  if (it.deletedFiles?.length) parts.push(`${it.deletedFiles.join(', ')} no longer exist${it.deletedFiles.length === 1 ? 's' : ''}.`);
  return parts.length ? parts.join(' ') : null;
}

/** Main report pointer to the Code Report. */
export function codeNote(m: ReportModel): string {
  const n = m.codeCount;
  return `${n} code explanation${n === 1 ? '' : 's'} / review${n === 1 ? '' : 's'} ${n === 1 ? 'is' : 'are'} in the Code Report (CodeRoof-Code-Report).`;
}

export const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '—');

/** Markdown export: the agreed answers exactly as the AI wrote them (they already are Markdown). */
export function renderMarkdownReport(m: ReportModel): string {
  const out: string[] = [
    `# ${m.title} — ${m.projectName}`,
    '',
    `Generated ${fmtDate(m.generatedAt)} · chats from ${fmtDate(m.from)} to ${fmtDate(m.to)}`,
    '',
    `**${m.counts.AGREED} agreed** · ${m.counts.DISAGREED} disagreed · ${m.counts.OPEN} open · ${m.counts.NEEDS_REVIEW} need review` +
      (m.counts.SUPERSEDED ? ` · ${m.counts.SUPERSEDED} superseded` : ''),
    '',
    `> ${m.intro}`,
    '',
  ];
  if (m.itemCount === 0) out.push(`_${m.emptyText}_`, '');
  if (m.codeCount) out.push(`> ${codeNote(m)}`, '');
  for (const s of m.sections) {
    out.push(`## ${s.topic}`, '');
    for (const it of s.items) {
      out.push(`### ${it.prompt.replace(/\n+/g, ' ')}`, '');
      if (!it.hideMeta) out.push(`_${it.status ? `**${STATUS_BADGE[it.status]}** · ` : ''}${fmtDate(it.timestamp)}${it.model ? ` · ${it.model}` : ''}${it.files?.length ? ` · ${it.files.join(', ')}` : ''}_`, '');
      const warn = staleWarning(it);
      if (warn) out.push(`> ⚠ ${warn}`, '');
      if (it.note) out.push(`> **Your note:** ${it.note}`, '');
      out.push(it.answer, '', '---', '');
    }
  }
  if (m.openTitles.length || m.reviewTitles.length) {
    out.push('## Not in this report yet', '');
    for (const t of m.reviewTitles) out.push(`- ? (needs review) ${t.replace(/\n+/g, ' ')}`);
    for (const t of m.openTitles) out.push(`- ○ (open) ${t.replace(/\n+/g, ' ')}`);
    out.push('');
  }
  if (m.olderTitles.length) {
    out.push('## Earlier answers (a newer one on the same files is above)', '');
    for (const t of m.olderTitles) out.push(`- ${t.replace(/\n+/g, ' ')}`);
    out.push('');
  }
  if (m.rejectedTitles.length) {
    out.push('## Left out — you disagreed', '');
    for (const t of m.rejectedTitles) out.push(`- ✗ ${t.replace(/\n+/g, ' ')}`);
    out.push('');
  }
  if (m.supersededTitles.length) {
    out.push('## Decision history (replaced by a newer decision)', '');
    for (const t of m.supersededTitles) out.push(`- ↺ ${t.replace(/\n+/g, ' ')}`);
    out.push('');
  }
  return out.join('\n');
}
