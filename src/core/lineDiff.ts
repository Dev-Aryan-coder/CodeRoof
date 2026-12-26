// Small line diff (no library): what was removed, what was added, with a few unchanged lines around it.

/** [kind, old line number, new line number, text]. '@' = lines left out here. */
export type DiffRow = [' ' | '+' | '-' | '@', number | null, number | null, string];

const CONTEXT = 3;
/** Above this many comparisons the middle is shown as "all old lines out, all new lines in". */
const MAX_CELLS = 4_000_000;

export const toLines = (text: string): string[] => {
  const l = text.replace(/\r\n?/g, '\n').split('\n');
  if (l[l.length - 1] === '') l.pop();
  return l;
};

/** Every line, unchanged ones included. */
function fullDiff(a: string[], b: string[]): DiffRow[] {
  let s = 0, ea = a.length, eb = b.length;
  while (s < ea && s < eb && a[s] === b[s]) s++;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const rows: DiffRow[] = [];
  for (let i = 0; i < s; i++) rows.push([' ', i + 1, i + 1, a[i]]);
  const n = ea - s, m = eb - s;
  let i = 0, j = 0;
  if (n && m && n * m <= MAX_CELLS) {
    // Longest common part, counted from the end.
    const w = m + 1, len = new Uint32Array((n + 1) * w);
    for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) {
      len[x * w + y] = a[s + x] === b[s + y] ? len[(x + 1) * w + y + 1] + 1 : Math.max(len[(x + 1) * w + y], len[x * w + y + 1]);
    }
    while (i < n && j < m) {
      if (a[s + i] === b[s + j]) { rows.push([' ', s + i + 1, s + j + 1, a[s + i]]); i++; j++; }
      else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) { rows.push(['-', s + i + 1, null, a[s + i]]); i++; }
      else { rows.push(['+', null, s + j + 1, b[s + j]]); j++; }
    }
  }
  for (; i < n; i++) rows.push(['-', s + i + 1, null, a[s + i]]);
  for (; j < m; j++) rows.push(['+', null, s + j + 1, b[s + j]]);
  for (let k = 0; ea + k < a.length; k++) rows.push([' ', ea + k + 1, eb + k + 1, a[ea + k]]);
  return rows;
}

/** The changed lines with some context. Empty when nothing changed. */
export function lineDiff(before: string, after: string): DiffRow[] {
  const rows = fullDiff(toLines(before), toLines(after));
  const keep = new Uint8Array(rows.length);
  rows.forEach((r, i) => { if (r[0] !== ' ') keep.fill(1, Math.max(0, i - CONTEXT), i + CONTEXT + 1); });
  const out: DiffRow[] = [];
  let gap = false;
  rows.forEach((r, i) => {
    if (!keep[i]) { gap = true; return; }
    if (gap) out.push(['@', null, null, '']);
    gap = false;
    out.push(r);
  });
  return out.length && gap ? [...out, ['@', null, null, '']] : out;
}
