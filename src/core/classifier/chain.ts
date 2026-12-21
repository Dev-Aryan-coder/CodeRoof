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
import { classifyByRules } from './rules';
import { ClassifierMode, Verdict } from './types';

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
    if (verdict) return verdict;
  }
  return rules; // weak rule result (or null) if no model answered
}

/** A turn that can be judged now: still undecided by anyone, and the user has sent a later message. */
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
      if (list[i].source === 'pending') out.push({ turn: list[i], nextMessage: list[i + 1].prompt });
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
  if (!t || t.source !== 'pending') return null;

  if (!verdict) {
    // Nobody had an opinion — leave it Open, but stop retrying.
    t.source = 'rules';
    t.reason = 'No clear reaction in your next message';
    t.confidence = null;
  } else {
    const sure = verdict.status !== 'OPEN' && verdict.confidence >= threshold;
    const fromModel = verdict.source !== 'rules';
    t.status = sure ? verdict.status : fromModel ? 'NEEDS_REVIEW' : 'OPEN';
    t.source = verdict.source;
    t.confidence = verdict.confidence;
    t.reason = verdict.reason || null;
    if (verdict.topic && !t.topic) t.topic = verdict.topic;
  }
  t.updatedAt = new Date().toISOString();
  return t.status;
}
