// Autopilot: the user only goes on prompting. This file decides WHEN something is checked and whether it is worth it.
// No AI and no vscode here, so every rule can be tested.
//
//  - quick checks (no AI): after each answer that changed files, as soon as the AI is really finished
//  - a deep check (the user's own AI): once for a whole piece of work, when the chat was quiet for some minutes,
//    and only when the changed code is risky. At most a few times a day
//  - it speaks up only for serious things, and it learns which kind of message somebody does not want

import * as fs from 'fs';
import * as path from 'path';
import { TurnFile } from './codeStore';
import { coderoofPaths } from './paths';
import { Turn } from './types';
import { Changes } from './verify/changes';

export const AUTO = { deepADay: 4, quietMs: 3 * 60_000, longestWaitMs: 25 * 60_000, settleMs: 8_000, hangMs: 15 * 60_000, oldMs: 6 * 3_600_000, riskFrom: 3, pieces: 8, popupEveryMs: 10 * 60_000 };

// ---- is it worth a deep check?

export interface Risk { score: number; why: string[] }
const NO_CODE = /\.(?:md|txt|css|scss|less|svg|png|jpe?g|lock|log|csv)$|(?:^|\/)(?:LICENSE|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|\.gitignore)$/i;
const TESTS = /(?:^|\/)(?:tests?|__tests__|spec|e2e|fixtures?|mocks?)\/|[._-](?:test|spec)\.\w+$|(?:Test|Tests)\.(?:java|kt|cs)$|(?:^|\/)test_\w+\.py$/i;
const AREAS: [string, number, RegExp][] = [
  ['login and access', 3, /(?:\b|_|[a-z](?=[A-Z]))(?:passwords?|passwd|log-?in|sign-?in|sign-?up|authenti\w+|authori[sz]\w+|auth|sessions?|jwt|csrf|permissions?|isAdmin|roles?|access_?tokens?|refresh_?tokens?|bcrypt|scrypt|argon2|encrypt\w*|decrypt\w*|cookies?)(?:\b|_|(?=[A-Z]))/i],
  ['money', 3, /\b(?:payments?|checkout|invoices?|stripe|razorpay|paypal|refunds?|wallet|billing|charge(?:Card|s)?)\b/i],
  ['stored data', 3, /\b(?:DROP|ALTER|CREATE)\s+TABLE\b|\bDELETE\s+FROM\b|\bINSERT\s+INTO\b|\bUPDATE\s+\w+\s+SET\b|\b(?:deleteMany|updateMany|createMany|dropColumn|addColumn|add_column|drop_column|saveAndFlush|bulk_create|\$executeRaw)\b|\b(?:rmSync|unlinkSync|rmtree|unlink|truncate)\s*\(/i],
  ['input from outside', 2, /\b(?:app|router|api|server|bp|blueprint)\.(?:post|put|patch|delete)\s*\(|@(?:Post|Put|Patch|Delete)(?:Mapping)?\b|\b(?:innerHTML|dangerouslySetInnerHTML|child_process|execSync|eval)\b|\bmulter\b|\bUploadFile\b|<form\b|\bonSubmit\b/],
];
/** Which risky areas did this work touch, and how big is it? Only new lines of real code count. */
export function riskOf(files: readonly TurnFile[]): Risk {
  const c = new Changes(files, NaN), hits = new Map<string, number>();
  let code = 0, lines = 0;
  for (const f of files) {
    if (NO_CODE.test(f.path) || TESTS.test(f.path)) continue;
    const rows = c.rows(f), added = rows ? rows.filter(r => r[0] === '+').map(r => r[3]) : f.existed === false || f.before === null ? (f.after ?? '').split('\n') : [];
    const real = added.filter(l => l.trim() && !/^\s*(?:\/\/|\*|\/\*|#|<!--)/.test(l) && l.length < 600);
    if (!real.length) continue;
    code++; lines += real.length;
    for (const [name, , re] of AREAS) hits.set(name, (hits.get(name) ?? 0) + real.filter(l => re.test(l)).length + (re.test(f.path.replace(/[/.]/g, ' ')) ? 2 : 0));
  }
  // One line that only mentions a word is no risk area.
  const found = AREAS.filter(([n]) => (hits.get(n) ?? 0) >= 2), size = (lines >= 250 ? 3 : lines >= 120 ? 2 : lines >= 50 ? 1 : 0) + (code >= 5 ? 1 : 0);
  return { score: found.reduce((n, a) => n + a[1], 0) + size, why: [...found.map(a => a[0]), ...(size >= 2 ? [`${lines} new lines in ${code} ${code === 1 ? 'file' : 'files'}`] : [])] };
}

// ---- memory, in .coderoof/autopilot.json

/** Kinds of messages. The user can be tired of one and still want the others. */
export type Kind = 'lie' | 'call' | 'unfinished' | 'deep';
export interface AutoState {
  /** Older answers are not touched. */
  since: string;
  /** Chat → everything up to this step had its deep check, or did not need one. */
  marks: Record<string, number>;
  day: string; deep: number;
  /** No deep check before this time: the limit of the AI was used up. */
  notBefore?: string;
  tired: Partial<Record<Kind, number>>;
  /** For the side bar. */
  last?: string;
}
const file = (root: string) => path.join(coderoofPaths(root).dir, 'autopilot.json');
const today = (now: number) => new Date(now).toISOString().slice(0, 10);
export function readAuto(root: string, now = Date.now()): AutoState {
  let s: Partial<AutoState> = {};
  try { const o = JSON.parse(fs.readFileSync(file(root), 'utf8')); if (o && typeof o === 'object' && !Array.isArray(o)) s = o; } catch { /* the first time */ }
  const obj = <T extends object>(v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as T;
  return { since: typeof s.since === 'string' && Number.isFinite(Date.parse(s.since)) ? s.since : new Date(now).toISOString(), marks: obj(s.marks), day: today(now), deep: s.day === today(now) ? Number(s.deep) || 0 : 0, tired: obj(s.tired), ...(typeof s.notBefore === 'string' ? { notBefore: s.notBefore } : {}), ...(typeof s.last === 'string' ? { last: s.last } : {}) };
}
export function writeAuto(root: string, s: AutoState): void {
  // Only the newest chats: the file must not grow for ever.
  const marks = Object.fromEntries(Object.entries(s.marks).slice(-60));
  fs.writeFileSync(file(root), JSON.stringify({ ...s, marks }, null, 1) + '\n');
}

/** What somebody did with a message. "closed" says little, "not useful" says much. */
export function learn(s: AutoState, kind: Kind, did: 'used' | 'closed' | 'not useful'): void {
  if (did === 'used') delete s.tired[kind];
  // A serious problem that was only closed is not a reason to be silent about the next one.
  else if (did === 'not useful' || kind !== 'deep') s.tired[kind] = Math.min(4, (s.tired[kind] ?? 0) + (did === 'closed' ? 0.5 : 1));
}
/** After three times "not useful" (or six times closed) this kind stays silent. It still stands in the dashboard. */
export const silent = (s: AutoState, kind: Kind) => (s.tired[kind] ?? 0) >= 3;

// ---- when?

export interface Chat { /** When something happened in this chat the last time (ms). */ active: number; /** The AI still works. Since when (ms), when that is known. */ busy: { since: number | null } | null }
export interface Piece { chat: string; turns: Turn[] }
export interface Plan { /** Answers for the quick checks. */ quick: Turn[]; /** Pieces of work that are finished. */ pieces: Piece[] }

const changed = (t: Turn) => !t.kind && !!t.wrote?.length;
/** What is there to do right now? Looks only at the recorded answers, so nothing is lost when the editor restarts. */
export function plan(s: AutoState, turns: readonly Turn[], chatOf: (id: string) => Chat, now = Date.now()): Plan {
  const start = Math.max(Date.parse(s.since), now - AUTO.oldMs), chats = new Map<string, Turn[]>(), out: Plan = { quick: [], pieces: [] };
  for (const t of turns) if (Date.parse(t.timestamp) >= start) chats.set(t.sessionId, [...(chats.get(t.sessionId) ?? []), t]);
  for (const [id, all] of chats) {
    all.sort((a, b) => a.stepIndex - b.stepIndex);
    const fresh = all.filter(t => t.stepIndex > (s.marks[id] ?? -1)), chat = chatOf(id);
    // A command that runs for a quarter of an hour hangs, or it is a server. Do not wait for it for ever.
    const busy = !!chat.busy && !(chat.busy.since !== null && now - chat.busy.since > AUTO.hangMs);
    if (busy || now - chat.active < AUTO.settleMs) continue;
    // Only the newest one: an older answer would be compared with files that a later answer changed again.
    const newest = all.filter(changed).pop();
    if (newest && !newest.verification) out.quick.push(newest);
    const first = fresh.find(changed);
    if (!first) continue;
    const quiet = now - chat.active >= AUTO.quietMs, waited = now - Date.parse(first.timestamp) >= AUTO.longestWaitMs;
    if (quiet || waited) out.pieces.push({ chat: id, turns: fresh.slice(-AUTO.pieces) });
  }
  return out;
}
