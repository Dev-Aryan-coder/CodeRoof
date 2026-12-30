// What stands around an answer: is the AI still at work, and what did a short "ok, agreed" agree to?

import * as fs from 'fs';
import { coderoofPaths } from '../paths';
import { isSafeTranscriptPath } from '../projectFiles';
import { parseTranscript } from '../transcript';
import { InboxEvent, Turn } from '../types';

export interface Busy { why: 'command' | 'writing'; /** ISO time, or null. */ since: string | null }
const TAIL = 200_000, WRITING_MS = 30 * 60_000, COMMAND_MS = 12 * 3_600_000;

/** Antigravity tells our hook "fullyIdle: false" when the AI paused but one of its commands still runs. */
function lastEvent(root: string, chat: string): InboxEvent | null {
  try {
    const file = coderoofPaths(root).inbox, size = fs.statSync(file).size, fd = fs.openSync(file, 'r'), buf = Buffer.alloc(Math.min(size, TAIL));
    try { fs.readSync(fd, buf, 0, buf.length, size - buf.length); } finally { fs.closeSync(fd); }
    for (const l of buf.toString('utf8').split('\n').reverse()) { try { const e = JSON.parse(l) as InboxEvent; if (e.conversationId === chat) return e; } catch { /* half a line */ } }
  } catch { /* no hook yet */ }
  return null;
}

/** Is the AI still working on exactly this answer? null = no, or not known. */
export function stillWorking(root: string, turn: Pick<Turn, 'sessionId' | 'stepIndex'>, transcript: string | undefined, now = Date.now()): Busy | null {
  if (!transcript || !isSafeTranscriptPath(transcript) || !fs.existsSync(transcript)) return null;
  const steps = parseTranscript(fs.readFileSync(transcript, 'utf8')), asked = steps.filter(s => s.type === 'USER_INPUT' && s.source === 'USER_EXPLICIT').pop();
  if (!asked || asked.step_index !== turn.stepIndex) return null; // the user went on since then
  const last = steps.filter(s => s.source === 'MODEL').pop(), changed = fs.statSync(transcript).mtimeMs, e = lastEvent(root, turn.sessionId);
  // After its last text the AI called a tool, and nothing told us that it stopped since then.
  const stopped = e && Date.parse(e.ts) >= changed - 2000;
  if (last && last.step_index > asked.step_index && !stopped && (last.type !== 'PLANNER_RESPONSE' || !!last.tool_calls?.length) && now - changed < WRITING_MS) return { why: 'writing', since: last.created_at ?? null };
  if (e?.fullyIdle === false && now - Date.parse(e.ts) < COMMAND_MS && Date.parse(e.ts) >= Date.parse(asked.created_at ?? '') - 1000) return { why: 'command', since: e.ts };
  return null;
}

const YES = /^(?:(?:yes|yep|yeah|yup|ya|ok|okay|okey|kk?|sure|a+g+r+e*d*|agreed|agree|right|correct|fine|good|great|perfect|nice|cool|sounds good|looks good|go|go ahead|go on|do it|do that|do this|do all|do both|both|all|all of (?:it|them)|start|start it|continue|proceed|next|build|build it|build both|make it|let'?s (?:go|do it|start)|please|pls|plz|now|then|and|it|this|that|first|one|option|number|step|part|haan?|ji|theek hai|thik hai|kar ?do|karo|chalo|\d+|[a-d])[\s,.!:;&+-]*)+$/i;
/** "agrred", "ok do it", "build 1 and 2": the real task stands in the message before. */
export const shortYes = (prompt: string) => { const p = prompt.replace(/[^\p{L}\p{N}\s,.!:;&'+-]/gu, ' ').trim(); return !!p && p.length <= 80 && YES.test(p); };

export interface Earlier { /** What was said before, newest last. */ text: string; /** The user only agreed to it. */ agreed: boolean }
/** For short messages: what the user and the assistant said right before. A long message explains itself. */
export function earlierTalk(turn: Turn, turns: readonly Turn[], max = 9000): Earlier | null {
  const agreed = shortYes(turn.prompt);
  if (!agreed && turn.prompt.trim().length > 160) return null;
  const chat = turns.filter(t => t.sessionId === turn.sessionId && t.stepIndex < turn.stepIndex).sort((a, b) => b.stepIndex - a.stepIndex), out: string[] = [];
  let left = max;
  for (const t of chat.slice(0, 3)) {
    const part = `The user: ${t.prompt.trim().slice(0, 1500)}\nThe assistant: ${t.answer.trim().slice(0, Math.max(500, left - 1500))}`;
    out.unshift(part); left -= part.length;
    // "ok" to an answer to "ok": one more step back. Otherwise the message right before is enough.
    if (left < 1000 || !shortYes(t.prompt)) break;
  }
  return out.length ? { text: out.join('\n\n'), agreed } : null;
}
