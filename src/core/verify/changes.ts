// What the answer really changed: from the stored old and new code. Facts for the Verifier, no AI.

import { TurnFile } from '../codeStore';
import { DiffRow, lineDiff } from '../lineDiff';
import { redactSecrets } from '../sanitizer';

const key = (p: string) => p.replace(/\\/g, '/').replace(/^\.?\//, '').toLowerCase();

export class Changes {
  private readonly byPath: Map<string, TurnFile>;
  /** `since` = when the user asked (ms), NaN when not known. `complete` = nothing else was changed, by nobody. */
  constructor(readonly files: readonly TurnFile[], readonly since: number, readonly complete = false, private readonly earlier: readonly string[] | null = null) { this.byPath = new Map(files.map(f => [key(f.path), f])); }

  /** Could an earlier answer of this chat have written it? Not known: files of the last 12 hours count as "could be". */
  maybeEarlier(rel: string, changedAt: number): boolean {
    return this.complete ? false : this.earlier ? this.earlier.some(f => key(f) === key(rel)) : changedAt > this.since - 12 * 3_600_000;
  }

  /** Full path, or the end of one. Undefined when nothing or more than one fits. */
  find(name: string): TurnFile | undefined {
    const n = key(name), hits = this.files.filter(f => key(f.path) === n || key(f.path).endsWith('/' + n));
    return this.byPath.get(n) ?? (hits.length === 1 ? hits[0] : undefined);
  }

  /** Lines out and in, or null when that is not known. Empty = written, but nothing is different. */
  rows(f: TurnFile): DiffRow[] | null {
    if (f.existed === false) return null;
    if (f.before !== null && f.after !== null) return lineDiff(f.before, f.after).filter(r => r[0] === '+' || r[0] === '-');
    return f.onlyEdits && f.edits.length ? f.edits.flatMap(e => lineDiff(e.from, e.to)).filter(r => r[0] === '+' || r[0] === '-') : null;
  }
}

/** "1-6, 8, 12-20" */
export function ranges(lines: readonly number[]): string {
  const out: string[] = [];
  for (let i = 0; i < lines.length;) {
    let j = i;
    while (lines[j + 1] === lines[j] + 1) j++;
    out.push(i === j ? `${lines[i]}` : `${lines[i]}-${lines[j]}`);
    i = j + 1;
  }
  return out.length > 40 ? `${out.slice(0, 40).join(', ')} and more` : out.join(', ');
}

const NOTE_LINES = 40, NOTE_CHARS = 2500;

/** For the AI: which lines of the file as it is NOW are new, and which old lines are gone. Secrets are masked. */
export function changeNote(f: TurnFile, now: string | null): { text: string; gone: number[] } | null {
  if (f.existed === false) return { text: `### ${f.path}: a NEW file, made by this answer`, gone: [] };
  if (f.before === null || now === null) return null;
  const rows = lineDiff(f.before, now), masked = redactSecrets(f.before.replace(/\r\n?/g, '\n')).split('\n');
  const added = rows.filter(r => r[0] === '+').map(r => r[2]!), gone: number[] = [];
  let text = `### ${f.path}: CHANGED by this answer. New lines now: ${ranges(added) || 'none'}. All other lines were there before.`, size = 0;
  const out = rows.filter(r => r[0] === '-' && r[3].trim()).map(r => r[1]!);
  if (out.length) text += '\nOld lines that are gone (old line number: code):';
  for (const n of out) {
    const line = `\nold ${n}: ${(masked[n - 1] ?? '').slice(0, 300)}`;
    if (gone.length >= NOTE_LINES || (size += line.length) > NOTE_CHARS) { text += `\n(${out.length - gone.length} more old lines are not shown)`; break; }
    text += line; gone.push(n);
  }
  return { text, gone };
}
