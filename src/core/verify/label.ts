// The words that a user reads for each result. One place for the editor, the dashboard, the terminal and the messages.

import { VerdictKind } from './types';

export interface Labelled { verdict: VerdictKind; lean?: 'supported' | 'wrong'; yours?: boolean }
export type Kind = 'wrong' | 'maybeWrong' | 'open' | 'maybeTrue' | 'yours' | 'true';
/** Worst first: that is the order in which a user should look. */
export const KINDS: readonly Kind[] = ['wrong', 'maybeWrong', 'open', 'maybeTrue', 'yours', 'true'];
export const LABEL: Record<Kind, { mark: string; text: string; short: string }> = {
  wrong: { mark: '❌', text: 'Wrong', short: 'wrong' },
  maybeWrong: { mark: '🟠', text: 'Probably wrong', short: 'probably wrong' },
  open: { mark: '🔎', text: 'Please look', short: 'to look at' },
  maybeTrue: { mark: '🟡', text: 'Probably true', short: 'probably true' },
  yours: { mark: '👤', text: 'Only you can decide', short: 'only you can decide' },
  true: { mark: '✅', text: 'True', short: 'true' },
};

export const kindOf = (r: Labelled): Kind => (r.verdict === 'supported' ? 'true' : r.verdict === 'wrong' ? 'wrong' : r.yours ? 'yours' : r.lean === 'supported' ? 'maybeTrue' : r.lean === 'wrong' ? 'maybeWrong' : 'open');

/** Is the own AI still at work? After this time it is not, whatever stands there. */
export const stillReading = (v: { at: string; reading?: boolean }, now = Date.now()) => v.reading === true && now - Date.parse(v.at) < 10 * 60_000;

/** ", goes against 1 earlier decision of yours", or nothing. */
export const conflictLine = (c: readonly unknown[] | undefined, sep = ', ') => (c?.length ? `${sep}goes against ${c.length} earlier ${c.length === 1 ? 'decision' : 'decisions'} of yours` : '');

/** ", 2 places to look at in the new code", or nothing. */
export const foundLine = (f: readonly unknown[] | undefined, sep = ', ') => (f?.length ? `${sep}${f.length} ${f.length === 1 ? 'place' : 'places'} in the new code to look at` : '');

/** "2 wrong, 1 probably true, 5 true". Wrong and true always stand there, also when they are 0. */
export function sumUp(results: readonly Labelled[], sep = ', ', marks = false): string {
  return KINDS.map(k => ({ k, n: results.filter(r => kindOf(r) === k).length })).filter(x => x.n || x.k === 'wrong' || x.k === 'true').map(x => `${marks ? `${LABEL[x.k].mark} ` : ''}${x.n} ${LABEL[x.k].short}`).join(sep);
}
