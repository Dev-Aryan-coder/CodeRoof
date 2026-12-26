// Level 1: deterministic rules. Instant, no AI, no network — works on any PC.
// Judges the PREVIOUS AI answer from the user's NEXT message. Returns null when the reaction is unclear.

import { Verdict } from './types';

const v = (status: Verdict['status'], confidence: number, reason: string): Verdict =>
  ({ status, confidence, reason, topic: null, source: 'rules' });

/** Pasted errors / stack traces = the previous answer didn't work. */
const ERROR_PATTERNS = [
  /\bException in thread\b/,
  /\b[A-Z][A-Za-z]+(Exception|Error)\b[:\s]/,        // NullPointerException:, TypeError:
  /^\s*at [\w.$<>]+\(.*:\d+\)/m,                      // Java stack frame
  /Traceback \(most recent call last\)/,              // Python
  /^\s*File ".*", line \d+/m,
  /\berror(\[E\d+\])?:/i,                             // rust / gcc / tsc style "error:"
  /\b(npm|yarn|pnpm) ERR!/,
  /\bUncaught\b/,
  /\bSegmentation fault\b/,
  /\bexit(ed)? (with )?code [1-9]\d*/i,
];

const DISAGREE_START = /^(no\b|nope\b|nah\b|wrong\b|incorrect\b|not (quite|really|right|correct|what)\b|that'?s (wrong|not|incorrect)\b|this is (wrong|not)\b|actually\b|wait\b)/i;
const DISAGREE_ANYWHERE = [
  /\b(doesn'?t|does not|didn'?t|did not|isn'?t|is not|won'?t|not) work(ing)?\b/i,
  /\bstill (getting|failing|broken|not|the same|doesn'?t|crash)/i,
  /\b(that'?s|this is|it'?s|you'?re) (wrong|incorrect|not right|not correct)\b/i,
  /\binstead\b/i,
  /\b(you|it) (made|has) a (mistake|bug|error)\b/i,
  /\b(not what i (asked|wanted|meant))\b/i,
  /\b(this|it) (gives|throws|returns|shows) (an? )?(error|exception)\b/i,
  /\b(hallucinat|made up|doesn'?t exist|does not exist)/i,
  /\btoo (complicated|complex|long|confusing)\b/i,
  /\b(i )?(don'?t|do not) understand\b/i,
  /\b(explain|say|write) (it|this|that)? ?(again|more simply|simpler|differently|in (a |the )?(simple|simpler|easier|easy))/i,
];

const AGREE_START = /^(thanks?\b|thank you\b|thx\b|ty\b|perfect\b|great\b|awesome\b|excellent\b|nice\b|cool\b|good\b|yes\b|yep\b|yeah\b|correct\b|exactly\b|right\b|done\b|lgtm\b|looks good\b|got it\b|understood\b|makes sense\b|ok(ay)?\b|sure\b|it works\b|works\b|working\b|that works\b|that'?s (it|right|correct|perfect|great)\b)/i;
const AGREE_ANYWHERE = [
  /\b(it|that|this) works( now| perfectly| fine)?\b/i,
  /\bworks? (perfectly|fine|great|now)\b/i,
  /\b(thanks|thank you)\b/i,
  /\bmakes sense\b/i,
  /\bgot it\b/i,
];
/** "now add login to that" — the user builds on the answer, which means they accepted it. */
const BUILDS_ON = /^(now|next|then|also|and now|great,? now|ok(ay)?,? now|cool,? now)\b[\s,]+(add|make|create|write|implement|change|update|do|show|use|let'?s|can you|how)/i;

/** "how do I…?", "what about emojis?" — a question is not agreement (small AI models often think it is). */
export function looksLikeQuestion(nextUserMessage: string): boolean {
  const msg = nextUserMessage.trim();
  return /\?\s*$/.test(msg) ||
    /^(what|how|why|when|where|which|who|whose|can|could|would|should|will|is|are|do|does|did|hmm+|what about)\b/i.test(msg);
}

/**
 * "Okay, what about Postgres?", "Nice, but is this safe?" — the friendly word is only an opening, the user asks something.
 * Not meant: "Thanks! What next?" (thanks is a sentence of its own) and "Thanks, can you also add tests?" (builds on the answer).
 */
export function asksAfterFriendlyWord(nextUserMessage: string): boolean {
  const parts = nextUserMessage.trim().split(/(?<=[.!])\s+|\n+/);
  if (AGREE_START.test(parts[0])) {
    const rest = parts[0].replace(AGREE_START, '').replace(/^[\s,;:.!–-]+/, '').replace(/^(?:but|so|and|then)\b[\s,]*/i, '');
    if (!rest || /^(?:do (?:it|that|this|so)|will do)\b/i.test(rest) || /^(?:can|could) (?:it|we) also\b/i.test(rest) || /^(?:can|could|would) you (?:please |also |now )*(?:add|make|create|write|implement|change|update|use|do|show)\b/i.test(rest)) return false;
    return looksLikeQuestion(rest);
  }
  const said = parts.find(p => AGREE_ANYWHERE.some(a => a.test(p)));
  return !!said && looksLikeQuestion(said);
}

export function classifyByRules(nextUserMessage: string): Verdict | null {
  const msg = nextUserMessage.trim();
  if (!msg) return null;

  // Disagreement signals win over agreement words ("thanks, but it doesn't work").
  if (ERROR_PATTERNS.some(p => p.test(msg))) return v('DISAGREED', 0.9, 'User pasted an error');
  if (DISAGREE_START.test(msg)) return v('DISAGREED', 0.9, 'User said it is wrong');
  const dis = DISAGREE_ANYWHERE.find(p => p.test(msg));
  if (dis) return v('DISAGREED', 0.85, 'User asked for a correction');

  if (BUILDS_ON.test(msg)) return v('AGREED', 0.85, 'User built on the answer');
  if (asksAfterFriendlyWord(msg)) return v('AGREED', 0.5, 'Your reply was a question — please check');
  if (AGREE_START.test(msg)) {
    // A short "thanks!" is very clear; a long message starting with "ok" is less so.
    return msg.length <= 80 ? v('AGREED', 0.9, 'User accepted the answer') : v('AGREED', 0.7, 'User seems to accept it');
  }
  if (AGREE_ANYWHERE.some(p => p.test(msg))) return v('AGREED', 0.8, 'User confirmed it works');

  return null; // unclear — e.g. a new, unrelated question
}
