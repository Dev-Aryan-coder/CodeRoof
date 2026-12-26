// The classifier chain + applying results to the ledger.
//
// auto  : rules → local AI (if running) → CodeRoof AI (if signed in) → nothing (stays Open)
// rules : rules only     local : rules → local AI     cloud : rules → CodeRoof AI     off : nothing
//
// Meaning of the outcome:
//   AGREED / DISAGREED  — a classifier was at least `threshold` sure
//   NEEDS_REVIEW        — an AI model looked but was NOT sure enough → user decides
//   OPEN                — nobody had an opinion (e.g. rules only and a new, unrelated question)

import { LedgerStore } from '../store';
import { Turn } from '../types';
import { asksAfterFriendlyWord, classifyByRules, looksLikeQuestion } from './rules';
import { ClassifierMode, Verdict } from './types';
import { normalizeTopic } from '../topics';

export interface ChainDeps {
  mode: ClassifierMode;
  threshold: number;
  /** Returns null when unavailable/failed. */
  local?: (prevAnswer: string, nextMsg: string) => Promise<Verdict | null>;
  cloud?: (prevAnswer: string, nextMsg: string) => Promise<Verdict | null>;
}

export async function runChain(prevAnswer: string, nextMsg: string, deps: ChainDeps): Promise<Verdict | null> {
  if (deps.mode === 'off') return null;

  const rules = classifyByRules(nextMsg);
  if (rules && rules.status !== 'OPEN' && rules.confidence >= deps.threshold) return rules;
  if (deps.mode === 'rules') return rules;

  const models: ChainDeps['local'][] =
    deps.mode === 'local' ? [deps.local]
    : deps.mode === 'cloud' ? [deps.cloud]
    : [deps.local, deps.cloud];

  for (const ask of models) {
    if (!ask) continue;
    const verdict = await ask(prevAnswer, nextMsg);
    if (verdict) return guardAgreement(verdict, nextMsg, rules);
  }
  return rules; // weak rule result (or null) if no model answered
}

/**
 * Safety net for the agreed-only report: an AI may say AGREED to a plain question
 * ("how do I connect mysql?", "what about emojis?") — small local models do this a lot.
 * Unless the rules also saw agreement, such a verdict is capped below the threshold → Needs Review (you decide).
 */
export function guardAgreement(verdict: Verdict, nextMsg: string, rules: Verdict | null): Verdict {
  if (verdict.status !== 'AGREED' || (rules?.status === 'AGREED' && !asksAfterFriendlyWord(nextMsg)) || !(looksLikeQuestion(nextMsg) || asksAfterFriendlyWord(nextMsg))) return verdict;
  return { ...verdict, confidence: Math.min(verdict.confidence, 0.5), reason: 'Your reply was a question — please check' };
}

/** A turn that can be judged now: still undecided by anyone, and the user has sent a later message. */
/** Evidence-labelled answer whose follow-up message hasn't been read yet. */
const awaitsReply = (t: Turn) => t.source === 'evidence' && !!t.evidence?.awaitingReply;

export interface Candidate { turn: Turn; nextMessage: string }

export function findCandidates(turns: readonly Turn[]): Candidate[] {
  const bySession = new Map<string, Turn[]>();
  for (const t of turns) {
    const list = bySession.get(t.sessionId) ?? [];
    list.push(t);
    bySession.set(t.sessionId, list);
  }
  const out: Candidate[] = [];
  for (const list of bySession.values()) {
    list.sort((a, b) => a.stepIndex - b.stepIndex);
    for (let i = 0; i < list.length - 1; i++) {
      if (list[i].source === 'pending' || awaitsReply(list[i])) out.push({ turn: list[i], nextMessage: list[i + 1].prompt });
    }
  }
  return out;
}

/**
 * Writes a verdict to the turn. Never touches a turn the user (or a classifier) already decided.
 * Returns the resulting status, or null if nothing was changed.
 */
export function applyVerdict(store: LedgerStore, id: string, verdict: Verdict | null, threshold: number) {
  const t = store.get(id);
  if (!t) return null;
  if (awaitsReply(t)) {
    // Phase 9: the answer's code was already found in a file. A clear reaction in the next message wins
    // ("thanks" → stays Agreed, "that broke it" → Disagreed); no clear reaction → the evidence stands.
    t.evidence!.awaitingReply = false;
    if (verdict && verdict.status !== 'OPEN' && verdict.confidence >= threshold) {
      t.status = verdict.status;
      t.source = verdict.source;
      t.confidence = verdict.confidence;
      t.reason = verdict.reason || null;
      t.suggestion = null;
      const topic = normalizeTopic(verdict.topic);
      if (topic && !t.topicByUser) t.topic = topic;
    }
    t.updatedAt = new Date().toISOString();
    return t.status;
  }
  if (t.source !== 'pending') return null;

  if (!verdict) {
    // Nobody had an opinion — leave it Open, but stop retrying.
    t.source = 'rules';
    t.reason = 'No clear reaction in your next message';
    t.confidence = null;
  } else {
    const sure = verdict.status !== 'OPEN' && verdict.confidence >= threshold;
    const fromModel = verdict.source !== 'rules';
    t.status = sure ? verdict.status : fromModel ? 'NEEDS_REVIEW' : 'OPEN';
    // Remember the AI's lean so the user can accept it in one click ("Accept AI suggestions").
    t.suggestion = t.status === 'NEEDS_REVIEW' && (verdict.status === 'AGREED' || verdict.status === 'DISAGREED') ? verdict.status : null;
    t.source = verdict.source;
    t.confidence = verdict.confidence;
    t.reason = verdict.reason || null;
    // The AI's topic is better than our guess, but never overrides one the user set.
    const topic = normalizeTopic(verdict.topic);
    if (topic && !t.topicByUser) t.topic = topic;
  }
  t.updatedAt = new Date().toISOString();
  return t.status;
}
