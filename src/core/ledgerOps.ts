// Pure ledger operations used by commands (no vscode imports).

import { LedgerStore } from './store';
import { Turn, TurnStatus } from './types';

export type StatusCounts = Record<TurnStatus, number> & { total: number };

export function countByStatus(turns: readonly Turn[]): StatusCounts {
  const c: StatusCounts = { AGREED: 0, DISAGREED: 0, OPEN: 0, NEEDS_REVIEW: 0, SUPERSEDED: 0, total: turns.length };
  for (const t of turns) c[t.status]++;
  return c;
}

/**
 * Manual decision by the user. Always wins over the classifier and is never overwritten automatically.
 * `note` undefined = keep the existing note; '' = clear it.
 */
export function setManualStatus(store: LedgerStore, id: string, status: TurnStatus, note?: string): Turn {
  const t = store.get(id);
  if (!t) throw new Error(`Turn not found: ${id}`);
  t.status = status;
  t.source = 'manual';
  t.confidence = 1;
  t.reason = 'Marked by user';
  t.suggestion = null;
  // Un-superseding by hand (e.g. back to Agreed) breaks the link to the newer answer.
  if (status !== 'SUPERSEDED') t.supersededById = null;
  if (note !== undefined) t.note = note.trim() === '' ? null : note.trim();
  t.updatedAt = new Date().toISOString();
  return t;
}

const SMALL_TALK = /^(hi|hii+|hello|hey|heyy+|yo|ok|okay|okk+|k|kk|thanks|thank you|thanks a lot|thank u|thx|ty|tysm|cool|nice|great|good|bye|goodbye|cya|sure|fine|alright|got it|ok thanks|okay thanks|perfect|awesome|lol|haha+|hmm+|wow|good morning|good night|gm|gn)$/;

/**
 * Small talk: the user's message is just "hi" / "thanks" / "ok" AND the AI's answer is short with no code.
 * ("yes" / "no" are not small talk — they often make the AI do real work.)
 */
export function isChatter(t: Pick<Turn, 'prompt' | 'answer'>): boolean {
  const p = t.prompt.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  return SMALL_TALK.test(p) && t.answer.length < 400 && !t.answer.includes('```');
}

/** Turns sorted newest first. */
export function newestFirst(turns: readonly Turn[]): Turn[] {
  return [...turns].sort((a, b) => b.timestamp.localeCompare(a.timestamp) || b.stepIndex - a.stepIndex);
}

/** Turns waiting for a decision: NEEDS_REVIEW first, then OPEN — newest first in each group. */
export function reviewQueue(turns: readonly Turn[]): Turn[] {
  const sorted = newestFirst(turns);
  return [...sorted.filter(t => t.status === 'NEEDS_REVIEW'), ...sorted.filter(t => t.status === 'OPEN')];
}

/** One-line preview for lists. */
export function preview(text: string, max = 80): string {
  const one = text.replace(/```[\s\S]*?```/g, '[code]').replace(/\s+/g, ' ').trim();
  return one.length > max ? one.slice(0, max - 1) + '…' : one;
}
