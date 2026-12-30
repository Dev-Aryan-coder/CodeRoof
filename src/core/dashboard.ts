// Data for the dashboard webview and the recap popup. Pure (no vscode) so it is unit-tested.

import { parseSummaries } from './codebase/summaries';
import * as fs from 'fs';
import { countByStatus, isChatter, preview, StatusCounts } from './ledgerOps';
import { coderoofPaths } from './paths';
import { codeAnswerKey, FileModified, splitCodeAnswers, staleFiles } from './reports/model';
import { deepLine } from './verify/deep';
import { conflictLine, foundLine, stillReading, sumUp } from './verify/label';
import { repairPrompt } from './verify/repair';
import { CodeKind, Source, Turn, TurnStatus } from './types';

/** What the webview gets per answer. Answers are capped so a huge one cannot freeze the panel. */
export interface DashboardTurn {
  id: string;
  sessionId: string;
  /** "hi" / "thanks" exchanges — hidden unless "Show small talk" is on. */
  chatter: boolean;
  suggestion: 'AGREED' | 'DISAGREED' | null;
  status: TurnStatus;
  source: Source;
  confidence: number | null;
  reason: string | null;
  prompt: string;
  answer: string;
  answerTruncated: boolean;
  note: string | null;
  timestamp: string;
  model: string | null;
  tokens: number;
  kind: CodeKind | null;
  files: string[];
  /** Project files the AI wrote or edited for this answer. */
  wrote: string[];
  topic: string | null;
  /** Phase 6: this AGREED answer may replace an older agreed one on the same topic — the user confirms. */
  replaces: { id: string; prompt: string; date: string } | null;
  /** This answer was replaced by a newer one. */
  replacedBy: { id: string; prompt: string } | null;
  /** Code answers: the same command on the same files was asked again — id of the newest answer (this one is older). */
  newerId: string | null;
  /** Code answers: files edited after this answer / deleted since (it may describe older code). */
  changedFiles: string[];
  deletedFiles: string[];
  /** Phase 9: file that holds this answer's code (Code-as-Evidence), and whether it was taken out again. */
  evidence: { file: string; matched: number; total: number; removed: boolean } | null;
  /** The last check of the Verifier, only the numbers. */
  verified: { supported: number; wrong: number; unknown: number; /** "❌ 1 wrong · 🟡 2 probably true · ✅ 4 true" */ text: string; /** The own AI is still at work. */ reading: boolean; /** Something to look at in the new code. */ found: number } | null;
  /** There is a ready message for the AI, and suggested code. */
  repair: boolean; suggestions: boolean;
  /** The last deep check in one line. */
  deep: { text: string; reading: boolean; bad: boolean } | null;
  /** /codebase-understand answers: the files it summarised and the user's ✓/✗ for each (null = follows the answer). */
  fileSummaries: { path: string; verdict: 'AGREED' | 'DISAGREED' | null }[] | null;
}

export interface SentEntry { ts: string; preview: string }

export interface AccountView {
  signedIn: boolean;
  email: string | null;
  plan: string | null;
  used: number | null;
  limit: number | null;
  /** 'off' (CodeRoof AI is switched off) | 'signed-out' | 'no-consent' | 'limited' | 'ready' */
  state: string;
}

export interface DashboardState {
  project: string;
  recording: boolean;
  counts: StatusCounts;
  total: number;
  codeCount: number;
  chatterCount: number;
  /** NEEDS_REVIEW answers where the AI leaned one way (bulk "Accept AI suggestions"). */
  suggestionCount: number;
  /** Phase 6: agreed answers that may replace an older decision (shown in "To decide"). */
  replaceCount: number;
  /** Relative path of the decisions rule file the AI reads, or null when Decision Sync is off. */
  decisionsFile: string | null;
  /** Chat name per conversation: its first real question. */
  chats: Record<string, string>;
  turns: DashboardTurn[];
  classifier: { mode: string; description: string };
  account: AccountView;
  sentToday: SentEntry[];
  commands: { name: string; what: string }[];
  generatedAt: string;
}

export const MAX_ANSWER_CHARS = 40_000;

/** Chat commands shown in the panel (installed as skills). */
export const CHAT_COMMANDS = [
  { name: '/report', what: 'Summary in chat' },
  { name: '/report-pdf', what: 'Save the agreed-only PDF' },
  { name: '/report-word', what: 'Save the agreed-only Word file' },
  { name: '/codeunderstand', what: 'Explain code for a beginner' },
  { name: '/codereview', what: 'Review with local numbers' },
  { name: '/codetest', what: 'Missing tests + smallest cases' },
  { name: '/codereport', what: 'Files touched + all code answers' },
  { name: '/codereport-pdf', what: 'Save the Code Report PDF' },
  { name: '/codebase-understand', what: 'PRO · map + summary of every file' },
  { name: '/codebase-review', what: 'PRO · worst files across the repo' },
  { name: '/codebase-test', what: 'PRO · untested files & endpoints' },
  { name: '/codebase-security', what: 'PRO · secrets, SQL injection, CORS…' },
  { name: '/codebase-report-pdf', what: 'PRO · save the Codebase Guide PDF' },
  { name: '/connect-coderoof', what: 'Check recording status' },
];

export function toDashboardTurn(t: Turn, byId: (id: string) => Turn | undefined = () => undefined): DashboardTurn {
  const old = t.supersedeSuggestion ? byId(t.supersedeSuggestion) : undefined;
  const newer = t.status === 'SUPERSEDED' && t.supersededById ? byId(t.supersededById) : undefined;
  const cut = t.answer.length > MAX_ANSWER_CHARS;
  return {
    id: t.id,
    sessionId: t.sessionId,
    chatter: isChatter(t) && !t.wrote?.length,
    suggestion: t.status === 'NEEDS_REVIEW' ? t.suggestion ?? null : null,
    status: t.status,
    source: t.source,
    confidence: t.confidence,
    reason: t.reason,
    prompt: t.prompt,
    answer: cut ? t.answer.slice(0, MAX_ANSWER_CHARS) : t.answer,
    answerTruncated: cut,
    note: t.note,
    timestamp: t.timestamp,
    model: t.model,
    tokens: t.inputTokens + t.outputTokens,
    kind: t.kind ?? null,
    files: t.files ?? [],
    wrote: t.wrote ?? [],
    topic: t.topic,
    replaces: old ? { id: old.id, prompt: preview(old.prompt, 140), date: old.timestamp } : null,
    replacedBy: newer ? { id: newer.id, prompt: preview(newer.prompt, 140) } : null,
    newerId: null,
    evidence: t.evidence ? { file: t.evidence.file, matched: t.evidence.matched, total: t.evidence.total, removed: !!t.evidence.removedAt } : null,
    verified: t.verification ? { supported: t.verification.supported, wrong: t.verification.wrong, unknown: t.verification.unknown, text: `${sumUp(t.verification.results, ' · ', true)}${foundLine(t.verification.found, ' · 🚧 ')}${conflictLine(t.verification.conflicts, ' · ⚠️ ')}`, reading: stillReading(t.verification), found: (t.verification.found?.length ?? 0) + (t.verification.conflicts?.length ?? 0) } : null,
    repair: !!repairPrompt(t), suggestions: !!t.deep?.problems.some(p => p.change),
    deep: !t.deep ? null : stillReading(t.deep) ? { text: '', reading: true, bad: false } : t.deep.reading ? null : { text: deepLine(t.deep), reading: false, bad: t.deep.problems.some(p => p.serious === 'high') || (!t.deep.agreed && t.deep.wishes.some(w => w.state === 'missing')) },
    fileSummaries: t.kind === 'codebase-understand'
      ? parseSummaries(t.answer).map(x => ({ path: x.path, verdict: t.fileVerdicts?.[x.path] ?? null }))
      : null,
    changedFiles: [],
    deletedFiles: [],
  };
}

/** Entries of .coderoof/sent-log.jsonl from today (local time), newest first. Never throws. */
export function readSentToday(root: string, now = new Date()): SentEntry[] {
  const file = coderoofPaths(root).sentLog;
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const today = now.toDateString();
  const out: SentEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line) as { ts?: string; payload?: Record<string, unknown> };
      if (!e.ts || new Date(e.ts).toDateString() !== today) continue;
      const p = e.payload ?? {};
      const parts = Object.values(p).filter((v): v is string => typeof v === 'string');
      out.push({ ts: e.ts, preview: parts.join(' → ').replace(/\s+/g, ' ').slice(0, 160) });
    } catch { /* skip bad line */ }
  }
  return out.reverse();
}

export function buildDashboardState(
  turns: readonly Turn[],
  opts: {
    project: string; recording: boolean; classifierMode: string; classifierDescription: string;
    account: AccountView; sentToday: SentEntry[]; now?: Date; decisionsFile?: string | null;
    /** Project file times, for the "file changed since" note on code answers. */
    fileModified?: FileModified;
  },
): DashboardState {
  const sorted = [...turns].sort((a, b) => b.timestamp.localeCompare(a.timestamp) || b.stepIndex - a.stepIndex);
  const index = new Map(turns.map(t => [t.id, t]));
  const dTurns = sorted.map(t => toDashboardTurn(t, id => index.get(id)));
  markCodeAnswers(turns, dTurns, opts.fileModified);
  return {
    project: opts.project,
    recording: opts.recording,
    counts: countByStatus(turns),
    total: turns.length,
    codeCount: turns.filter(t => t.kind || t.wrote?.length).length,
    chatterCount: dTurns.filter(t => t.chatter).length,
    suggestionCount: dTurns.filter(t => t.suggestion && !t.newerId).length,
    replaceCount: dTurns.filter(t => t.replaces).length,
    decisionsFile: opts.decisionsFile ?? null,
    chats: chatTitles(turns),
    turns: dTurns,
    classifier: { mode: opts.classifierMode, description: opts.classifierDescription },
    account: opts.account,
    sentToday: opts.sentToday,
    commands: CHAT_COMMANDS,
    generatedAt: (opts.now ?? new Date()).toISOString(),
  };
}

/**
 * Same rules as the Code Report: an older copy of a re-asked code answer points at the newest one (and leaves
 * "To decide"); code answers whose files changed afterwards are flagged. File times are read once per file.
 */
function markCodeAnswers(turns: readonly Turn[], dTurns: DashboardTurn[], fileModified?: FileModified): void {
  const byId = new Map(dTurns.map(d => [d.id, d]));
  const { current, older } = splitCodeAnswers(turns);
  const newestByKey = new Map(current.map(t => [codeAnswerKey(t), t.id]));
  for (const t of older) {
    const d = byId.get(t.id);
    if (d) d.newerId = newestByKey.get(codeAnswerKey(t)) ?? null;
  }
  if (!fileModified) return;
  const cache = new Map<string, number | null>();
  const cached: FileModified = f => {
    if (!cache.has(f)) cache.set(f, fileModified(f));
    return cache.get(f)!;
  };
  for (const t of current) {
    const d = byId.get(t.id);
    if (!d) continue;
    const st = staleFiles(t, cached);
    d.changedFiles = st.changed;
    d.deletedFiles = st.deleted;
  }
}

/** Ids of older copies of re-asked code answers (they never need a decision). */
export function olderCodeAnswerIds(turns: readonly Turn[]): Set<string> {
  return new Set(splitCodeAnswers(turns).older.map(t => t.id));
}

/** Each conversation is named after its first real question (small talk skipped). */
export function chatTitles(turns: readonly Turn[]): Record<string, string> {
  const first = new Map<string, Turn>();
  const byTime = [...turns].sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.stepIndex - b.stepIndex);
  for (const t of byTime) if (!first.has(t.sessionId) && !isChatter(t) && t.prompt.trim()) first.set(t.sessionId, t);
  for (const t of byTime) if (!first.has(t.sessionId)) first.set(t.sessionId, t);
  return Object.fromEntries([...first].map(([s, t]) => [s, preview(t.prompt, 60) || 'Chat']));
}

/** Ids that "Accept AI suggestions" would change, with the status each gets. */
export function acceptableSuggestions(turns: readonly Turn[]): { id: string; status: 'AGREED' | 'DISAGREED' }[] {
  const older = olderCodeAnswerIds(turns);
  return turns.filter(t => t.status === 'NEEDS_REVIEW' && t.suggestion && !older.has(t.id)).map(t => ({ id: t.id, status: t.suggestion! }));
}

// ---- Recap ---------------------------------------------------------------------------------------

/** Status of every answer when the last recap was shown. */
export type RecapSnapshot = Record<string, TurnStatus>;

export interface Recap { newAgreed: number; newDisagreed: number; needReview: number; newAnswers: number; text: string }

export function snapshotOf(turns: readonly Turn[]): RecapSnapshot {
  return Object.fromEntries(turns.map(t => [t.id, t.status]));
}

/** What changed since the snapshot. null = nothing new → no popup. */
export function buildRecap(turns: readonly Turn[], last: RecapSnapshot): Recap | null {
  let newAgreed = 0, newDisagreed = 0, newAnswers = 0;
  for (const t of turns) {
    const before = last[t.id];
    if (before === undefined) newAnswers++;
    if (t.status === 'AGREED' && before !== 'AGREED') newAgreed++;
    if (t.status === 'DISAGREED' && before !== 'DISAGREED') newDisagreed++;
  }
  const needReview = turns.filter(t => t.status === 'NEEDS_REVIEW').length;
  const newReview = turns.filter(t => t.status === 'NEEDS_REVIEW' && last[t.id] !== 'NEEDS_REVIEW').length;
  if (!newAgreed && !newDisagreed && !newAnswers && !newReview) return null;

  const parts: string[] = [];
  if (newAnswers) parts.push(`${newAnswers} new answer${newAnswers === 1 ? '' : 's'}`);
  if (newAgreed) parts.push(`${newAgreed} agreed`);
  if (newDisagreed) parts.push(`${newDisagreed} disagreed`);
  if (needReview) parts.push(`${needReview} need${needReview === 1 ? 's' : ''} your review`);
  const replaces = turns.filter(t => t.supersedeSuggestion).length;
  if (replaces) parts.push(`${replaces} may replace an older decision`);
  return { newAgreed, newDisagreed, needReview, newAnswers, text: `CodeRoof: ${parts.join(' · ')}` };
}
