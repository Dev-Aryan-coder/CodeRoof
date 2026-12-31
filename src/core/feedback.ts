// "Send feedback": the text for a GitHub issue or for a message to the developer. Holds only what the person wrote
// and the versions: no code, no answers, no names of files or projects. Nothing is sent from here.

import { redactSecrets } from './sanitizer';

export type FeedbackKind = 'problem' | 'false-alarm' | 'idea' | 'praise';

export interface Feedback {
  kind: FeedbackKind;
  text: string;
  /** Version of CodeRoof. */
  version: string;
  /** For example "Antigravity 1.107.0". */
  editor: string;
  /** For example "win32". */
  system: string;
}

export const ISSUES_URL = 'https://github.com/Dev-Aryan-coder/CodeRoof/issues/new';
/** Windows and some browsers cut very long addresses. */
export const MAX_URL = 1900;

const TITLE: Record<FeedbackKind, string> = {
  problem: 'Problem', 'false-alarm': 'CodeRoof was wrong', idea: 'Idea', praise: 'Feedback',
};

const SYSTEM: Record<string, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };

function clean(text: string): string {
  // Half an emoji (a broken paste) would make encodeURIComponent throw.
  return redactSecrets(text).replace(/\p{Surrogate}/gu, '').trim();
}

export function feedbackTitle(f: Feedback): string {
  const chars = [...(clean(f.text).split(/\r?\n/)[0] ?? '')];
  const first = chars.length > 60 ? `${chars.slice(0, 59).join('')}…` : chars.join('');
  return first ? `${TITLE[f.kind]}: ${first}` : TITLE[f.kind];
}

export function feedbackBody(f: Feedback): string {
  return `${clean(f.text) || '(Please write here what happened, or what you would like.)'}\n\n---\n` +
    `CodeRoof ${f.version} · ${f.editor} · ${SYSTEM[f.system] ?? f.system}`;
}

/** Everything as one text, for WhatsApp, a mail or a chat. */
export function feedbackMessage(f: Feedback): string {
  return `CodeRoof feedback (${TITLE[f.kind]})\n\n${feedbackBody(f)}`;
}

/** Address of the filled-in GitHub form. `cut` = the text was too long for an address and ends with "…". */
export function feedbackUrl(f: Feedback): { url: string; cut: boolean } {
  const make = (text: string) =>
    `${ISSUES_URL}?title=${encodeURIComponent(feedbackTitle(f))}&body=${encodeURIComponent(feedbackBody({ ...f, text }))}`;
  const chars = [...clean(f.text)]; // whole characters, so that an emoji is never cut in half
  const full = make(chars.join(''));
  if (full.length <= MAX_URL) return { url: full, cut: false };
  let lo = 0, hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (make(`${chars.slice(0, mid).join('')}…`).length <= MAX_URL) lo = mid; else hi = mid - 1;
  }
  return { url: make(`${chars.slice(0, lo).join('')}…`), cut: true };
}
