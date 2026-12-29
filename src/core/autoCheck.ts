// "Check by itself": right after the AI says "Done!", CodeRoof compares the answer with the project, without any AI.
// Sentences that are clearly not true go back to the assistant once, so that it does the work or corrects its answer.
//
// The rules that keep this harmless:
//  - off until the user switches it on, for each project
//  - only ❌ with proof from our own program. "Cannot check" is never sent back
//  - at most one round for each question of the user. Never when the user stopped the AI, or while it still works
//  - nothing is written into the project, and nothing leaves this computer. When anything fails, the chat goes on as always

import * as fs from 'fs';
import * as path from 'path';
import { missingBlocks, readSeen } from './explain';
import { turnFiles } from './fileChanges';
import { coderoofPaths } from './paths';
import { isSafeTranscriptPath } from './projectFiles';
import { extractTurns, parseTranscript } from './transcript';
import { Turn } from './types';
import { verifyAnswer } from './verify';
import { labelsOnly } from './verify/claims';
import { oneLine } from './verify/text';

export const MAX_POINTS = 5;
/** The hook has 10 seconds. After this time the answer is left alone. */
const MAX_MS = 6500;
const KEEP_LINES = 200;

export interface AutoCheckEntry { at: string; conversationId: string; stepIndex: number; /** Sentences that went back to the AI. Empty: the answer was fine, or this was the second round. */ sent: string[]; /** Second round: what is still not true. */ left?: string[] }
export interface StopEvent { conversationId: string; transcriptPath: string; continuationActive?: boolean }

const logFile = (root: string) => path.join(coderoofPaths(root).dir, 'autocheck.jsonl');
export function readAutoChecks(root: string): AutoCheckEntry[] {
  try { return fs.readFileSync(logFile(root), 'utf8').split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l) as AutoCheckEntry]; } catch { return []; } }); } catch { return []; }
}
function remember(root: string, e: AutoCheckEntry): void {
  const all = [...readAutoChecks(root), e].slice(-KEEP_LINES);
  fs.writeFileSync(logFile(root), all.map(x => JSON.stringify(x)).join('\n') + '\n');
}

/** What the assistant reads. Its own words are quoted as data, and it is told not to do more than needed. */
export function messageFor(points: readonly { text: string; reason: string }[]): string {
  return `CodeRoof compared your last answer with the project files. ${points.length === 1 ? 'This sentence is' : 'These sentences are'} not true:\n\n`
    + points.map((p, i) => `${i + 1}. You wrote: "${p.text}"\n   Found: ${p.reason}`).join('\n')
    + '\n\nFor each point: do the work now if the user asked for it. If the user did not ask for it, or you cannot do it, say plainly that it was not done. Change nothing else. Then write your answer again, only with things that are really true.';
}

/** An explanation that skips functions goes back once: the user asked for all of the code. */
function unexplained(root: string, ev: StopEvent, t: { prompt: string; answer: string; stepIndex: number; files: string[] }, now: Date): string | null {
  const again = ev.continuationActive === true || readAutoChecks(root).some(e => e.conversationId === ev.conversationId && e.stepIndex === t.stepIndex && e.sent.length > 0);
  if (again) return null;
  const gone = missingBlocks(t.answer, readSeen(root, t.files)).slice(0, 12).map(g => `${g.file} L${g.block.from}–${g.block.to} · ${g.block.title}`);
  if (!gone.length) return null;
  remember(root, { at: now.toISOString(), conversationId: ev.conversationId, stepIndex: t.stepIndex, sent: gone.map(g => `not explained: ${g}`) });
  return `CodeRoof compared your explanation with the files. ${gone.length === 1 ? 'This piece of code has' : 'These pieces of code have'} no explanation yet:\n\n${gone.map(g => `- ${g}`).join('\n')}\n\nWrite your whole answer again in the same format, now with one \`#### L…\` heading and an explanation for each of them too. Change no files.`;
}

/** Returns the text that goes back to the AI, or null when the chat should simply end. */
export async function autoCheck(root: string, ev: StopEvent, now = new Date()): Promise<string | null> {
  if (!isSafeTranscriptPath(ev.transcriptPath) || !fs.existsSync(ev.transcriptPath)) return null;
  const steps = parseTranscript(fs.readFileSync(ev.transcriptPath, 'utf8')), raw = extractTurns(steps), t = raw[raw.length - 1];
  if (!t || t.isCoderoofCommand || !t.answer.trim()) return null;
  if (t.codeKind === 'codeunderstand') return unexplained(root, ev, t, now);
  if (t.codeKind) return null;
  const log = readAutoChecks(root), again = ev.continuationActive === true || log.some(e => e.conversationId === ev.conversationId && e.stepIndex === t.stepIndex && e.sent.length > 0);

  const files = turnFiles(root, steps, t.stepIndex, ev.conversationId);
  const earlier = raw.slice(0, -1).slice(-40).flatMap(r => turnFiles(root, steps, r.stepIndex, ev.conversationId).map(f => f.path));
  const turn = { id: `${ev.conversationId}:${t.stepIndex}`, sessionId: ev.conversationId, stepIndex: t.stepIndex, prompt: t.prompt, answer: t.answer, timestamp: t.timestamp } as Turn;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>(done => { timer = setTimeout(() => done(null), MAX_MS); });
  const run = await Promise.race([verifyAnswer(root, turn, { files, earlier: raw.length > 41 ? null : earlier }), late]);
  clearTimeout(timer);
  if (!run) return null;

  const seen = new Set<string>(), points = run.results.filter(r => r.verdict === 'wrong' && r.by === 'program' && r.claim.kind !== 'tests')
    .map(r => ({ text: oneLine(labelsOnly(r.claim.text)).replace(/"/g, "'").slice(0, 200), reason: oneLine(r.reason).slice(0, 200) }))
    .filter(p => !seen.has(p.text) && !!seen.add(p.text)).slice(0, MAX_POINTS);
  const texts = points.map(p => p.text);
  if (again) { remember(root, { at: now.toISOString(), conversationId: ev.conversationId, stepIndex: t.stepIndex, sent: [], left: texts }); return null; }
  if (!points.length) return null;
  remember(root, { at: now.toISOString(), conversationId: ev.conversationId, stepIndex: t.stepIndex, sent: texts });
  return messageFor(points);
}
