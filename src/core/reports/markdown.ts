// Tiny Markdown reader used by the PDF and Word builders.
// It only decides HOW text is shown (heading / list / code / bold) — the words themselves are kept verbatim.

export type Inline = { text: string; bold?: boolean; italic?: boolean; code?: boolean };

export type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'code'; lang: string; text: string }
  /** The first row is the head. Every row has the same number of cells. */
  | { type: 'table'; rows: string[][] }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'quote'; text: string }
  | { type: 'rule' }
  | { type: 'para'; text: string };

export function parseBlocks(md: string): Block[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ type: 'para', text: para.join(' ').trim() });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const fence = line.match(/^\s*(```|~~~)\s*([\w+#.-]*)/);
    if (fence) {
      flush();
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      blocks.push({ type: 'code', lang: fence[2] ?? '', text: body.join('\n') });
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) { // Markdown table
      flush();
      const rows: string[] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++].trim());
      i--;
      const cells = rows.map(cellsOf), rule = cells.findIndex(r => r.every(c => /^:?-+:?$/.test(c)));
      const body = cells.filter((_, k) => k !== rule), cols = Math.max(...body.map(r => r.length), 0);
      if (rule !== 1 || cols > 8) blocks.push({ type: 'code', lang: 'table', text: rows.join('\n') }); // not a real table, or too wide for a page
      else blocks.push({ type: 'table', rows: body.map(r => [...r, ...Array<string>(cols - r.length).fill('')]) });
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { flush(); blocks.push({ type: 'heading', level: h[1].length, text: h[2].trim() }); continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); blocks.push({ type: 'rule' }); continue; }

    const li = line.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
    if (li) {
      flush();
      const ordered = /\d/.test(li[1]);
      const items = [li[2]];
      while (i + 1 < lines.length) {
        const next = lines[i + 1].match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
        if (next && /\d/.test(next[1]) === ordered) { items.push(next[2]); i++; continue; }
        // indented continuation line of the previous item
        if (lines[i + 1].trim() && /^\s{2,}\S/.test(lines[i + 1]) && !/^\s*```/.test(lines[i + 1])) {
          items[items.length - 1] += ' ' + lines[++i].trim();
          continue;
        }
        break;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    const q = line.match(/^\s*>\s?(.*)$/);
    if (q) { flush(); blocks.push({ type: 'quote', text: q[1] }); continue; }

    if (!line.trim()) { flush(); continue; }
    if (/^\s*\*\*[^*]+\*\*/.test(line) && /^\*\*[^*]+(?::\*\*|\*\*:)/.test(line.trim())) flush(); // a label starts its own line
    para.push(line.trim());
  }
  flush();
  return blocks;
}

/** `| a | b \| c |` → a, b | c. A line inside `code` does not divide cells either. */
function cellsOf(row: string): string[] {
  const out: string[] = [''];
  let code = false;
  for (let i = 0, s = row.replace(/^\|/, '').replace(/\|$/, ''); i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { out[out.length - 1] += '|'; i++; continue; }
    if (s[i] === '`') code = !code;
    if (s[i] === '|' && !code) out.push(''); else out[out.length - 1] += s[i];
  }
  return out.map(c => c.trim());
}

/** Headings for the table of contents: files and the pieces of code in them. */
export interface TocEntry { level: 0 | 1 | 2; text: string }
export const plainText = (md: string) => parseInline(md).map(r => r.text).join('');
/** The line number in front of code that CodeRoof added. */
export const LINE_NO = /^(\s*\d+ \|)(?: (.*))?$/;

/** **bold**, *italic* / _italic_, `code`, [text](url) → styled runs. Unknown syntax is left as-is. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\s][^*]*\*)|(\b_[^_\s][^_]*_\b)|(\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    const t = m[0];
    if (m[1]) out.push({ text: t.slice(1, -1), code: true });
    // Bold / italic may contain `code` etc. — parse the inside too, then add the style.
    else if (m[2] || m[3]) out.push(...parseInline(t.slice(2, -2)).map(r => ({ ...r, bold: true })));
    else if (m[4] || m[5]) out.push(...parseInline(t.slice(1, -1)).map(r => ({ ...r, italic: true })));
    else if (m[6]) out.push({ text: t.replace(/^\[([^\]]+)\]\(([^)]+)\)$/, '$1 ($2)') });
    last = m.index + t.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out.filter(r => r.text !== '');
}
