// "What do I do now?": one ready message for the AI chat, made from what Verify and the Deep check found. No AI needed.
// And the suggested code of a Deep check problem, only when its old lines really stand in the file.

import { Turn } from '../types';
import { oneLine } from './text';

/** Replace these lines by those. `line` = where the old lines start. */
export interface Change { file: string; line: number; old: string; new: string }
const MAX_POINTS = 12;
const lines = (s: string) => s.replace(/\r\n?/g, '\n').split('\n'), flat = (s: string) => s.trim().replace(/\s+/g, ' ');

/** Where the old lines stand: exactly one place, or -1. Spaces at the start may differ, an AI often gets them wrong. */
export function findOld(text: string, old: string): number {
  const all = lines(text).map(flat), want = lines(old).map(flat);
  while (want.length && !want[0]) want.shift();
  while (want.length && !want[want.length - 1]) want.pop();
  if (!want.length || want.join('').length < 6) return -1;
  let at = -1;
  for (let i = 0; i + want.length <= all.length; i++) if (want.every((w, k) => all[i + k] === w)) { if (at >= 0) return -1; at = i; }
  return at;
}
const balance = (s: string) => ['()', '[]', '{}'].map(p => s.split(p[0]).length - s.split(p[1]).length).join();
/** Checks a suggestion of an AI. Null when the old lines are not there (once), or the brackets would not fit any more. */
export function realChange(text: string, file: string, old: unknown, now: unknown): Change | null {
  if (typeof old !== 'string' || typeof now !== 'string' || !old.trim() || old.length > 3000 || now.length > 4000 || /\[(?:REDACTED|HIDDEN|EMAIL)/.test(old + now)) return null;
  const a = lines(old.replace(/^\n+|\s+$/g, '')), b = lines(now.replace(/^\n+|\s+$/g, ''));
  while (a.length && !a[0].trim()) a.shift();
  if (a.length > 40 || b.length > 60 || a.map(flat).join('\n') === b.map(flat).join('\n')) return null;
  const at = findOld(text, a.join('\n'));
  if (at < 0 || balance(a.join('\n')) !== balance(b.join('\n'))) return null;
  // Our file has the right spaces at the start of the line. The new lines move by the same amount.
  const real = lines(text).slice(at, at + a.length), pad = (s: string) => /^[ \t]*/.exec(s)![0], have = pad(a[0]), want = pad(real[0]);
  const move = (l: string) => (!l.trim() ? '' : have === want ? l : l.startsWith(have) ? want + l.slice(have.length) : want + l.trimStart());
  return { file, line: at + 1, old: real.join('\n'), new: b.map(move).join('\n') };
}
/** The whole file with the suggestion in it, or null when the file is different by now. */
export function applyChange(text: string, c: Change): string | null {
  const at = findOld(text, c.old);
  if (at < 0) return null;
  const end = text.includes('\r\n') ? '\r\n' : '\n', all = lines(text);
  all.splice(at, lines(c.old).length, ...(c.new === '' ? [] : lines(c.new)));
  return all.join(end);
}

export interface Point { title: string; more: string[] }
/** Everything that somebody could repair now, the worst first. */
export function openPoints(t: Pick<Turn, 'verification' | 'deep'>): Point[] {
  const v = t.verification, d = t.deep && !t.deep.reading ? t.deep : null, q = (s: string) => `"${oneLine(s).replace(/"/g, "'")}"`;
  return [
    ...(v?.results ?? []).filter(r => r.verdict === 'wrong').map(r => ({ title: `You wrote ${q(r.text)}, but this is not true.`, more: [`Found: ${oneLine(r.reason)}`, ...(r.proof ? [`Where: ${oneLine(r.proof)}`] : [])] })),
    ...(v?.conflicts ?? []).map(c => ({ title: `${c}. Which one is right? Ask me before you change it.`, more: [] })),
    ...(v?.found ?? []).map(f => ({ title: f.kind === 'api' ? `${f.file}:${f.line} ${f.what}.` : `${f.file}:${f.line} is not finished: ${f.what}.`, more: [`Code: ${f.code}`, ...(f.note ? [`The address stands in ${f.note}`] : [])] })),
    ...(d?.problems ?? []).map(p => ({ title: `${p.title}.`, more: [`When: ${p.when}`, `Then: ${p.then}`, `Where: ${p.steps.map(s => s.place.split(/\s/)[0]).join(', ')}`, ...(p.fix ? [`Idea: ${p.fix}`] : [])] })),
    // From a list that somebody only agreed to, nothing is ordered here: it may be meant as steps.
    ...(d?.agreed ? [] : (d?.wishes ?? []).filter(w => w.state === 'missing' || w.state === 'partly')).map(w => ({ title: `I asked for this, and it is ${w.state === 'missing' ? 'not there' : 'only partly there'}: ${w.text}.`, more: w.why ? [`Found: ${w.why}`] : [] })),
  ];
}

/** The message for the chat, or null when there is nothing to repair. */
export function repairPrompt(t: Pick<Turn, 'verification' | 'deep'>): string | null {
  const all = openPoints(t), now = all.slice(0, MAX_POINTS);
  if (!now.length) return null;
  return [
    'A check of your last work found these points. Look at each one in the code first. If a point is not right, leave the code as it is and tell me why.', '',
    ...now.flatMap((p, i) => [`${i + 1}. ${p.title}`, ...p.more.map(m => `   ${m}`)]), '',
    'Rules:',
    '- Repair the cause, with the smallest change that works. Change nothing else.',
    '- No TODO, no placeholder, no fake data.',
    '- Add or change a test for each point where the project has tests, and run all tests. If a test run does not end, stop it and tell me.',
    '- At the end write one line for each point: what you changed and in which file, or why you did not. Say plainly what is still open.',
    ...(all.length > now.length ? ['', `There are ${all.length - now.length} more points. We do them after these.`] : []),
  ].join('\n');
}
