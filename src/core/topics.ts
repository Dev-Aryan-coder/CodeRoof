// Phase 6 — topics + "does this replace an earlier decision?" suggestions. 0 AI, no vscode imports.
//
// A topic is a short kebab-case label ("database", "authentication", "string-reverse"). It comes from, in order of trust:
//   1. the user (manual edit — never overwritten),
//   2. the AI labeller (local AI / CodeRoof AI return one with each verdict),
//   3. a 0-token guess from the user's message (known subjects only — otherwise no topic).
// Replacement suggestions are only ever SUGGESTIONS: the user confirms each one. Nothing is superseded automatically.

import { isChatter } from './ledgerOps';
import { LedgerStore } from './store';
import { Turn } from './types';

interface Subject {
  topic: string;
  re: RegExp;
  /** A "choice" subject: a newer agreed answer usually REPLACES an older one (MySQL → Postgres). Others just group. */
  choice: boolean;
}

export const SUBJECTS: Subject[] = [
  { topic: 'database', choice: true, re: /\b(databases?|db|mysql|postgres(?:ql)?|sqlite|mongo(?:db)?|mariadb|prisma|sequelize|typeorm|hibernate|jpa|supabase|firebase|firestore|dynamodb|orm)\b/ },
  { topic: 'authentication', choice: true, re: /\b(auth|authentication|log ?in|sign ?in|sign ?up|jwt|oauth2?|sessions?|passwords?|bcrypt|clerk|auth0|passport)\b/ },
  { topic: 'styling', choice: true, re: /\b(css|tailwind|bootstrap|styling|styles?|sass|scss|dark mode|theme|material ui|mui|chakra|shadcn)\b/ },
  { topic: 'testing', choice: true, re: /\b(tests?|testing|jest|vitest|mocha|pytest|junit|playwright|cypress|e2e)\b/ },
  { topic: 'deployment', choice: true, re: /\b(deploy(?:ment|ing)?|hosting|host it|docker|kubernetes|k8s|vercel|netlify|render\.com|railway|heroku|aws|azure|gcp|ci ?\/ ?cd|github actions)\b/ },
  { topic: 'state-management', choice: true, re: /\b(redux|zustand|mobx|recoil|jotai|context api|state management)\b/ },
  { topic: 'frontend-framework', choice: true, re: /\b(react|vue|angular|svelte|next\.?js|nuxt|remix|vite)\b/ },
  { topic: 'backend-framework', choice: true, re: /\b(express|spring(?: boot)?|django|flask|fastapi|nest\.?js|laravel|rails|koa|hono)\b/ },
  { topic: 'payments', choice: true, re: /\b(payments?|stripe|razorpay|paypal|billing|checkout|subscriptions?)\b/ },
  { topic: 'package-manager', choice: true, re: /\b(npm|yarn|pnpm|bun|pip|poetry|maven|gradle)\b/ },
  { topic: 'validation', choice: false, re: /\b(validat(?:e|ion|ing)|zod|joi|yup)\b/ },
  { topic: 'error-handling', choice: false, re: /\b(error handling|exceptions?|try ?\/? ?catch|errors?)\b/ },
  { topic: 'caching', choice: false, re: /\b(cache|caching|redis|memcached)\b/ },
  { topic: 'logging', choice: false, re: /\b(logging|logger|logs?|winston|pino|log4j)\b/ },
  { topic: 'api-design', choice: false, re: /\b(rest|api|apis|endpoints?|graphql|routes?|routing)\b/ },
];
const BY_TOPIC = new Map(SUBJECTS.map(s => [s.topic, s]));

const clean = (s: string) => s.toLowerCase().replace(/```[\s\S]*?```/g, ' ').replace(/[`*_#>]/g, ' ').replace(/\s+/g, ' ');

/**
 * 0-token guess from the user's message, or null. A "choice" subject (database, auth, framework…) wins over a
 * grouping one (logging, api…) — "move the logs db to postgres" is about the database. Ties: mentioned first.
 */
export function guessTopic(prompt: string): string | null {
  const text = clean(prompt).slice(0, 600);
  let best: { topic: string; at: number; choice: boolean } | null = null;
  for (const s of SUBJECTS) {
    const m = s.re.exec(text);
    if (!m) continue;
    const better = !best || (s.choice && !best.choice) || (s.choice === best.choice && m.index < best.at);
    if (better) best = { topic: s.topic, at: m.index, choice: s.choice };
  }
  return best?.topic ?? null;
}

/** Any label (from the AI or the user) → kebab-case, mapped onto a known subject when it clearly is one. */
export function normalizeTopic(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const words = raw.toLowerCase().replace(/[^a-z0-9.+#]+/g, ' ').trim();
  if (!words) return null;
  const known = guessTopic(words);
  if (known) return known;
  const kebab = words.split(' ').slice(0, 4).join('-').replace(/[.+#]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return kebab.slice(0, 40) || null;
}

/** Topics where a newer agreed answer may replace an older one. Labels from the AI / user (not in our list) count too. */
export function isChoiceTopic(topic: string | null): boolean {
  if (!topic) return false;
  return BY_TOPIC.get(topic)?.choice ?? true;
}

/** "state-management" → "State Management". */
export function topicTitle(topic: string | null): string {
  if (!topic) return 'General';
  return topic.split(/[-_\s]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
}

/** Turns that carry decisions: not code commands (those go in the Code Report) and not small talk. */
export const isDecisionTurn = (t: Turn) => !t.kind && !isChatter(t);

const byTime = (a: Turn, b: Turn) => a.timestamp.localeCompare(b.timestamp) || a.stepIndex - b.stepIndex;

/**
 * Recomputes everything derived from the ledger. Returns true if any turn changed (caller saves).
 *  - fills in a guessed topic where none is set yet (also for old ledgers);
 *  - for each AGREED answer on a "choice" topic, suggests the latest OLDER agreed answer on the same topic as the one
 *    it replaces — unless the user already said "keep both" for that pair.
 */
export function refreshDerived(turns: readonly Turn[]): boolean {
  let changed = false;
  const lastAgreed = new Map<string, Turn>();
  for (const t of [...turns].sort(byTime)) {
    if (!t.topic && !t.topicByUser && isDecisionTurn(t)) {
      const g = guessTopic(t.prompt);
      if (g) { t.topic = g; changed = true; }
    }
    let suggestion: string | null = null;
    if (t.status === 'AGREED' && t.topic && isDecisionTurn(t) && isChoiceTopic(t.topic)) {
      const older = lastAgreed.get(t.topic);
      if (older && !(t.keptWith ?? []).includes(older.id)) suggestion = older.id;
      lastAgreed.set(t.topic, t);
    }
    if ((t.supersedeSuggestion ?? null) !== suggestion) { t.supersedeSuggestion = suggestion; changed = true; }
  }
  return changed;
}

/** User: "Yes, this replaces it" → the older answer becomes SUPERSEDED (out of the report), linked to the newer one. */
export function acceptSupersede(store: LedgerStore, id: string): Turn | null {
  const t = store.get(id);
  const old = t?.supersedeSuggestion ? store.get(t.supersedeSuggestion) : undefined;
  if (!t || !old) return null;
  const now = new Date().toISOString();
  old.status = 'SUPERSEDED';
  old.supersededById = t.id;
  old.source = 'manual';
  old.confidence = 1;
  old.reason = 'Replaced by a newer decision';
  old.suggestion = null;
  old.updatedAt = now;
  t.supersedeSuggestion = null;
  t.updatedAt = now;
  return old;
}

/** User: "No, keep both" → never suggest this pair again. */
export function keepBoth(store: LedgerStore, id: string): boolean {
  const t = store.get(id);
  if (!t?.supersedeSuggestion) return false;
  t.keptWith = [...new Set([...(t.keptWith ?? []), t.supersedeSuggestion])];
  t.supersedeSuggestion = null;
  t.updatedAt = new Date().toISOString();
  return true;
}

/** Manual topic edit. '' clears it (a cleared topic is not guessed again). Returns the stored topic. */
export function setTopic(store: LedgerStore, id: string, raw: string): string | null {
  const t = store.get(id);
  if (!t) throw new Error(`Turn not found: ${id}`);
  t.topic = raw.trim() ? normalizeTopic(raw) : null;
  t.topicByUser = true;
  t.updatedAt = new Date().toISOString();
  return t.topic;
}
