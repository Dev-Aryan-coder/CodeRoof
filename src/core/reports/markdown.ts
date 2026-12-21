// Tiny Markdown reader used by the PDF and Word builders.
// It only decides HOW text is shown (heading / list / code / bold) — the words themselves are kept verbatim.

export type Inline = { text: string; bold?: boolean; italic?: boolean; code?: boolean };

export type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'code'; lang: string; text: string }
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
    if (/^\s*\|.*\|\s*$/.test(line)) { // Markdown table → keep as monospace text
      flush();
      const rows: string[] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++].trim());
      i--;
      blocks.push({ type: 'code', lang: 'table', text: rows.join('\n') });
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
    para.push(line.trim());
  }
  flush();
  return blocks;
}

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
