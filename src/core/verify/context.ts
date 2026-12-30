// What stands around an answer: is the AI still at work, and what did a short "ok, agreed" agree to?

import * as fs from 'fs';
import { TurnFile } from '../codeStore';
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

/** The user asked something new, and the answer to it is not finished. `after` = the last question that we have recorded. */
export function newQuestion(root: string, chat: string, after: number, transcript: string | undefined, now = Date.now()): Busy | null {
  if (!transcript || !isSafeTranscriptPath(transcript) || !fs.existsSync(transcript)) return null;
  const asked = parseTranscript(fs.readFileSync(transcript, 'utf8')).filter(s => s.type === 'USER_INPUT' && s.source === 'USER_EXPLICIT').pop(), at = Date.parse(asked?.created_at ?? '');
  if (!asked || asked.step_index <= after || now - fs.statSync(transcript).mtimeMs > WRITING_MS) return null;
  const e = lastEvent(root, chat);
  // Finished, but never recorded: one of our own commands, or recording was paused.
  if (e && e.fullyIdle !== false && Date.parse(e.ts) >= at) return null;
  return { why: 'writing', since: asked.created_at ?? null };
}

const YES = /^(?:(?:yes|yep|yeah|yup|ya|ok|okay|okey|kk?|sure|a+g+r+e*d*|agreed|agree|right|correct|fine|good|great|perfect|nice|cool|sounds good|looks good|go|go ahead|go on|do it|do that|do this|do all|do both|both|all|all of (?:it|them)|start|start it|continue|proceed|next|build|build it|build both|make it|let'?s (?:go|do it|start)|please|pls|plz|now|then|and|it|this|that|first|one|option|number|step|part|haan?|ji|theek hai|thik hai|kar ?do|karo|chalo|\d+|[a-d])[\s,.!:;&+-]*)+$/i;
/** "agrred", "ok do it", "build 1 and 2": the real task stands in the message before. */
export const shortYes = (prompt: string) => { const p = prompt.replace(/[^\p{L}\p{N}\s,.!:;&'+-]/gu, ' ').trim(); return !!p && p.length <= 80 && YES.test(p); };

const REACTION = /^(?:(?:yes|ok|okay|now|it|its|it's|this|that|all|everything|still|is|are|the|app|code|very|so|too|also|really|thanks?|thank you|thx|ty|great|good|nice|cool|perfect|awesome|super|wow|job|work|works|working|worked|fine|done|well|bro|man|sir|checked|tested|i|you|looks?|good|love)[\s,.!:;&+-]*)+$/i;
/** "this works", "thanks, looks good": nothing new is wanted. The work it speaks about came before. */
export const noTask = (prompt: string) => { const p = prompt.replace(/[^\p{L}\p{N}\s,.!:;&'+-]/gu, ' ').trim(); return shortYes(prompt) || (!!p && p.length <= 80 && REACTION.test(p)); };

export interface Work { /** This answer and those before that belong to the same task, oldest first. */ turns: Turn[]; /** The message with the real task. Null when it was not recorded. */ root: Turn | null; /** The user only agreed to what the root answer offered. */ agreed: boolean }
/** "this works" <- "agreed" <- a list of ideas: one piece of work, although it has several answers. */
export function wholeWork(turn: Turn, turns: readonly Turn[]): Work {
  if (turn.kind || !noTask(turn.prompt)) return { turns: [turn], root: turn, agreed: false };
  const chat = turns.filter(t => t.sessionId === turn.sessionId && t.stepIndex < turn.stepIndex && !t.kind).sort((a, b) => b.stepIndex - a.stepIndex), out = [turn];
  for (const t of chat.slice(0, 6)) {
    if (noTask(t.prompt)) { out.unshift(t); continue; }
    // "ok" right after an answer that built something, or offered something? When it changed files, it is part of the work.
    const agreed = shortYes(out[0].prompt) && !t.wrote?.length;
    return { turns: agreed ? out : [t, ...out], root: t, agreed };
  }
  return { turns: out, root: null, agreed: false };
}

/** Old code from the first answer, new code from the last one. Null when nothing is known. */
export function mergeFiles(lists: readonly (readonly TurnFile[] | null)[]): TurnFile[] | null {
  const out = new Map<string, TurnFile>();
  for (const l of lists) for (const f of l ?? []) {
    const was = out.get(f.path);
    out.set(f.path, was ? { path: f.path, existed: was.existed, before: was.before, after: f.after, edits: [...was.edits, ...f.edits], onlyEdits: was.onlyEdits && f.onlyEdits } : f);
  }
  return lists.some(l => l) ? [...out.values()] : null;
}

export interface Earlier { /** What was said before, newest last. */ text: string; /** Where the wishes stand: in the offer that the user agreed to, in the first of the earlier messages, in the message itself, or in all messages together. */ wishes: 'offer' | 'before' | 'message' | 'several' }
/** For short messages: what the user and the assistant said right before. A long message explains itself. */
export function earlierTalk(turn: Turn, turns: readonly Turn[], max = 9000): Earlier | null {
  const say = (t: Turn, room: number) => `The user: ${t.prompt.trim().slice(0, 1500)}\nThe assistant: ${t.answer.trim().slice(0, Math.max(500, room))}`;
  if (noTask(turn.prompt)) {
    const w = wholeWork(turn, turns);
    if (!w.root || w.root === turn) return null;
    const between = w.turns.filter(t => t !== turn && t !== w.root);
    return { text: [say(w.root, max - 1500 - between.length * 1500), ...between.map(t => say(t, 1200))].join('\n\n'), wishes: w.agreed ? 'offer' : 'before' };
  }
  if (turn.prompt.trim().length > 160) return null;
  const last = turns.filter(t => t.sessionId === turn.sessionId && t.stepIndex < turn.stepIndex).sort((a, b) => b.stepIndex - a.stepIndex)[0];
  return last ? { text: say(last, max - 1500), wishes: 'message' } : null;
}

/** For Autopilot: one piece of work with several requests, for example five quick prompts. Null: one answer, use the normal way. */
export function pieceTalk(piece: readonly Turn[], turns: readonly Turn[], max = 9000): Earlier | null {
  if (piece.length < 2) return null;
  const last = piece[piece.length - 1], head = noTask(piece[0].prompt) ? wholeWork(piece[0], turns).root : null, before = piece.slice(0, -1);
  // Only "ok" and "thanks" after one task: the normal way knows that better.
  if (piece.filter(t => !noTask(t.prompt)).length + (head ? 1 : 0) < 2) return null;
  const room = Math.floor(max / (before.length + (head ? 2 : 1)));
  return { wishes: 'several', text: [...(head ? [head] : []), ...before].filter(t => t !== last).map(t => `The user: ${t.prompt.trim().slice(0, Math.floor(room * .5))}\nThe assistant: ${t.answer.trim().slice(0, Math.floor(room * (t === head ? .9 : .4)))}`).join('\n\n') };
}
