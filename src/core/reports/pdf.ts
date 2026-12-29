// PDF report with pdfkit — 0 AI tokens. Answers are printed verbatim; Markdown only controls styling.

import * as fs from 'fs';
import PDFDocument from 'pdfkit';
import { Block, Inline, LINE_NO, parseBlocks, parseInline, plainText } from './markdown';
import { codeNote, fmtDate, ReportModel, staleWarning, STATUS_BADGE } from './model';

type Doc = PDFKit.PDFDocument;
/** "New idea — middleware: …", also in Hindi reports: the label stays in bold in front. */
const IDEA = /^\*\*(?:New idea|Naya idea|नया)/i;

const COLORS = { text: '#1f2328', muted: '#656d76', accent: '#2f6f4f', codeBg: '#f2f4f6', codeText: '#24292f', rule: '#d0d7de', note: '#fff8e5', warn: '#9a6700', warnBg: '#fff1d6' };
/** Code Report status badges. */
const BADGE_COLOR: Partial<Record<string, string>> = { AGREED: '#2f6f4f', OPEN: '#656d76', NEEDS_REVIEW: '#9a6700' };

/** System fonts with full Unicode; falls back to the PDF standard fonts (Latin only). */
const FONT_CANDIDATES = {
  body: ['C:/Windows/Fonts/arial.ttf', '/System/Library/Fonts/Supplemental/Arial.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'],
  bold: ['C:/Windows/Fonts/arialbd.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'],
  italic: ['C:/Windows/Fonts/ariali.ttf', '/System/Library/Fonts/Supplemental/Arial Italic.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf'],
  mono: ['C:/Windows/Fonts/consola.ttf', '/System/Library/Fonts/Supplemental/Courier New.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'],
  monoBold: ['C:/Windows/Fonts/consolab.ttf', '/System/Library/Fonts/Supplemental/Courier New Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf'],
};
const STANDARD = { body: 'Helvetica', bold: 'Helvetica-Bold', italic: 'Helvetica-Oblique', mono: 'Courier', monoBold: 'Courier-Bold' };
type FontKey = keyof typeof STANDARD;

/** Arial has no Indian letters. An explanation in Hindi needs its own font. */
const INDIC = /[\u0900-\u0DFF\u200C\u200D]+(?:[\s.,:;!?()-]*[\u0900-\u0DFF\u200C\u200D]+)*/g;
const INDIC_FONTS: [string, string | undefined, string | undefined][] = [['C:/Windows/Fonts/Nirmala.ttc', 'NirmalaUI', 'NirmalaUI-Bold'], ['C:/Windows/Fonts/Nirmala.ttf', undefined, undefined], ['/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf', undefined, undefined]];
function indicFont(doc: Doc): boolean {
  for (const [file, name, bold] of INDIC_FONTS) {
    if (!fs.existsSync(file)) continue;
    try { doc.registerFont('indic', file, name); doc.registerFont('indicBold', file, bold); doc.font('indic').font('indicBold').font('body'); return true; } catch { /* the next one */ }
  }
  return false;
}

function setupFonts(doc: Doc): { unicode: boolean } {
  const found = Object.fromEntries(
    (Object.keys(FONT_CANDIDATES) as FontKey[]).map(k => [k, FONT_CANDIDATES[k].find(p => fs.existsSync(p))]),
  ) as Record<FontKey, string | undefined>;
  const unicode = Object.values(found).every(Boolean);
  for (const k of Object.keys(STANDARD) as FontKey[]) {
    doc.registerFont(k, unicode ? found[k]! : STANDARD[k]);
  }
  return { unicode };
}

/** Standard PDF fonts only know Latin-1-ish characters; emoji are dropped either way (no emoji font). */
function makeCleaner(unicode: boolean) {
  return (s: string) => {
    const noEmoji = s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '');
    return unicode ? noEmoji : noEmoji.replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/g, '?');
  };
}

export async function renderPdf(model: ReportModel): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 56, bottom: 64, left: 56, right: 56 },
    bufferPages: true,
    info: { Title: `${model.title} — ${model.projectName}`, Creator: 'CodeRoof', Producer: 'CodeRoof (pdfkit)' },
  });
  const chunks: Buffer[] = [];
  doc.on('data', c => chunks.push(c as Buffer));
  const done = new Promise<Buffer>(resolve => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const { unicode } = setupFonts(doc);
  const clean = makeCleaner(unicode), indic = unicode && /[\u0900-\u0DFF]/.test(JSON.stringify(model.sections)) && indicFont(doc);
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const ensure = (h: number) => { if (doc.y + h > bottom()) doc.addPage(); };

  const inlineRuns = (runs: Inline[], size: number, opts: PDFKit.Mixins.TextOptions = {}) => {
    if (indic) runs = runs.flatMap(r => {
      const out: Inline[] = [];
      let last = 0;
      for (const m of r.text.matchAll(INDIC)) { if (m.index! > last) out.push({ ...r, text: r.text.slice(last, m.index) }); out.push({ ...r, code: false, text: m[0] }); last = m.index! + m[0].length; }
      if (last < r.text.length) out.push({ ...r, text: r.text.slice(last) });
      return out;
    });
    if (runs.length === 0) return;
    doc.font('body');
    const ground = (doc as unknown as { _font: { ascender: number } })._font.ascender;
    runs.forEach((r, i) => {
      const font: FontKey = r.code ? 'mono' : r.bold ? 'bold' : r.italic ? 'italic' : 'body';
      doc.font(indic && /[\u0900-\u0DFF]/.test(r.text) ? (r.bold ? 'indicBold' : 'indic') : font).fontSize(r.code ? size - 1 : size).fillColor(r.code ? COLORS.accent : COLORS.text);
      // Every font has its own height. All words of a line stand on the same ground as the normal text.
      doc.text(clean(r.text), { ...opts, baseline: -(ground * size) / 1000, continued: i < runs.length - 1 });
    });
  };
  const paragraph = (text: string, size = 10.5, opts: PDFKit.Mixins.TextOptions = {}) => {
    ensure(size * 2);
    // A new idea is what a learner looks for later: it gets a line at its side.
    const idea = IDEA.test(text), top = doc.y, page = doc.bufferedPageRange().count;
    doc.x = idea ? left + 12 : (opts as { indentX?: number }).indentX ?? left;
    inlineRuns(parseInline(text), size, { width: width - (doc.x - left), lineGap: 2, ...opts });
    if (idea) { const from = doc.bufferedPageRange().count > page ? doc.page.margins.top : top; doc.moveTo(left + 3, from).lineTo(left + 3, doc.y).lineWidth(2.5).strokeColor(COLORS.accent).stroke(); doc.x = left; }
    doc.moveDown(0.35);
  };

  const codeBlock = (text: string, lang: string) => {
    const size = 8.5;
    const pad = 6;
    doc.font('mono').fontSize(size);
    const lines = clean(text).split('\n'), withNumbers = lines.length > 0 && LINE_NO.test(lines[0]);
    if (lang && lang !== 'table' && lang !== 'text' && !withNumbers) {
      ensure(30);
      doc.font('bold').fontSize(7.5).fillColor(COLORS.muted).text(lang.toUpperCase(), left, doc.y);
      doc.font('mono').fontSize(size);
    }
    doc.y += 2;
    lines.forEach((line, i) => {
      const no = withNumbers ? LINE_NO.exec(line) : null, side = no ? doc.widthOfString(no[1]) + 6 : 0;
      const t = (no ? no[2] : line) || ' ';
      const h = doc.heightOfString(t, { width: width - pad * 2 - side }) + (i === 0 || i === lines.length - 1 ? pad / 2 : 0);
      if (doc.y + h > bottom()) doc.addPage();
      const top = doc.y;
      doc.rect(left, top, width, h + 1).fill(COLORS.codeBg); // +1 avoids hairline gaps between lines
      const y = top + (i === 0 ? pad / 2 : 0);
      doc.font('mono').fontSize(size);
      if (no) doc.fillColor(COLORS.muted).text(no[1], left + pad, y, { lineBreak: false });
      doc.fillColor(COLORS.codeText).text(t, left + pad + side, y, { width: width - pad * 2 - side });
      doc.y = top + h;
    });
    doc.x = left;
    doc.moveDown(0.6);
  };

  const table = (rows: string[][]) => {
    const size = 9, pad = 5, longest = rows[0].map((_, c) => Math.min(60, Math.max(8, ...rows.map(r => plainText(r[c]).length)))), sum = longest.reduce((a, b) => a + b, 0);
    const w = longest.map(n => (width * n) / sum), x = w.map((_, c) => left + w.slice(0, c).reduce((a, b) => a + b, 0));
    doc.y += 2;
    rows.forEach((r, i) => {
      doc.font(i ? 'body' : 'bold').fontSize(size);
      const h = Math.max(...r.map((cell, c) => doc.heightOfString(clean(plainText(cell)) || ' ', { width: w[c] - pad * 2 - 4, lineGap: 1 }))) + pad * 2;
      if (doc.y + h > bottom()) doc.addPage();
      const top = doc.y;
      if (i === 0) doc.rect(left, top, width, h).fill(COLORS.codeBg);
      let end = top + h;
      r.forEach((cell, c) => { doc.x = x[c] + pad; doc.y = top + pad; inlineRuns(parseInline(cell).map(q => ({ ...q, bold: q.bold || i === 0 })), size, { width: w[c] - pad * 2, lineGap: 1 }); end = Math.max(end, doc.y + pad - 1); });
      doc.moveTo(left, end).lineTo(left + width, end).lineWidth(0.5).strokeColor(COLORS.rule).stroke();
      doc.y = end;
    });
    doc.x = left;
    doc.moveDown(0.7);
  };

  // Contents: pages are reserved now and filled at the end, when the page numbers are known.
  const toc: { level: 0 | 1 | 2; text: string; page: number; id: string }[] = [], isCode = model.variant !== 'main';
  const mark = (level: 0 | 1 | 2, text: string) => {
    if (!isCode) return;
    const id = `c${toc.length}`;
    doc.addNamedDestination(id, 'XYZ', left, doc.y, null as unknown as number);
    toc.push({ level, text: clean(plainText(text)), page: doc.bufferedPageRange().count - 1, id });
  };

  const block = (b: Block, next?: Block) => {
    switch (b.type) {
      case 'heading': {
        const size = [0, 14, 13.5, 13, 11.5, 10.5, 10.5][b.level];
        ensure(next?.type === 'code' ? Math.min(220, 60 + next.text.split('\n').length * 11) : size * 4);
        doc.moveDown(b.level === 4 ? 0.8 : 0.5);
        if (b.level === 3) mark(1, b.text); else if (b.level === 4) mark(2, b.text);
        doc.x = left;
        inlineRuns(parseInline(b.text).map(r => ({ ...r, bold: true })), size, { width });
        doc.moveDown(0.25);
        break;
      }
      case 'code': codeBlock(b.text, b.lang); break;
      case 'table': table(b.rows); break;
      case 'list':
        b.items.forEach((item, i) => {
          ensure(20);
          const y = doc.y;
          doc.font('body').fontSize(10.5).fillColor(COLORS.text).text(b.ordered ? `${i + 1}.` : '•', left + 6, y, { width: 18 });
          doc.y = y;
          doc.x = left + 24;
          inlineRuns(parseInline(item), 10.5, { width: width - 24, lineGap: 2 });
          doc.moveDown(0.2);
        });
        doc.x = left;
        doc.moveDown(0.25);
        break;
      case 'quote': {
        ensure(24);
        const top = doc.y;
        doc.x = left + 12;
        inlineRuns(parseInline(b.text).map(r => ({ ...r, italic: !r.code })), 10.5, { width: width - 12 });
        doc.moveTo(left + 3, top).lineTo(left + 3, doc.y).lineWidth(2).strokeColor(COLORS.rule).stroke();
        doc.x = left;
        doc.moveDown(0.35);
        break;
      }
      case 'rule':
        ensure(12);
        doc.moveTo(left, doc.y + 4).lineTo(left + width, doc.y + 4).lineWidth(0.5).strokeColor(COLORS.rule).stroke();
        doc.moveDown(0.8);
        break;
      default: paragraph(b.text);
    }
  };

  // ---- Cover / summary ----
  doc.font('bold').fontSize(22).fillColor(COLORS.accent).text(model.title, left, doc.y);
  doc.font('body').fontSize(13).fillColor(COLORS.text).text(clean(model.projectName));
  doc.moveDown(0.4);
  doc.font('body').fontSize(9.5).fillColor(COLORS.muted)
    .text(`Generated ${fmtDate(model.generatedAt)}   ·   Chats from ${fmtDate(model.from)} to ${fmtDate(model.to)}`);
  doc.moveDown(0.8);

  const c = model.counts;
  const boxTop = doc.y;
  doc.roundedRect(left, boxTop, width, 52, 6).fill(COLORS.codeBg);
  const stats: [string, number][] = [['Agreed', c.AGREED], ['Disagreed', c.DISAGREED], ['Open', c.OPEN], ['Needs review', c.NEEDS_REVIEW]];
  stats.forEach(([label, n], i) => {
    const x = left + 14 + i * (width / 4);
    doc.font('bold').fontSize(16).fillColor(i === 0 ? COLORS.accent : COLORS.text).text(String(n), x, boxTop + 9, { width: width / 4 - 20 });
    doc.font('body').fontSize(8.5).fillColor(COLORS.muted).text(label, x, boxTop + 31, { width: width / 4 - 20 });
  });
  doc.y = boxTop + 64;
  doc.x = left;
  doc.font('italic').fontSize(9.5).fillColor(COLORS.muted).text(model.intro, { width });
  doc.moveDown(1);
  if (model.codeCount) {
    doc.font('body').fontSize(9.5).fillColor(COLORS.text).text(codeNote(model), { width });
    doc.moveDown(0.8);
  }

  if (model.itemCount === 0) {
    doc.font('body').fontSize(11).fillColor(COLORS.text).text(model.emptyText);
  }

  // ---- Contents (Code Report and Codebase Guide) ----
  const planned = model.sections.flatMap(s => s.items.flatMap(it => [{ level: 0 }, ...parseBlocks(it.answer).flatMap(b => (b.type === 'heading' && (b.level === 3 || b.level === 4) ? [{ level: b.level - 2 }] : []))]));
  const ROWS = 46, depth = planned.length > ROWS * 4 ? (planned.filter(p => p.level < 2).length > ROWS * 4 ? 0 : 1) : 2, rows = planned.filter(p => p.level <= depth).length;
  // A short list stands on the first page, a long one gets its own pages.
  const onCover = isCode && rows > 3 && doc.y + 40 + rows * 14.4 < bottom(), coverY = doc.y + 6;
  const tocPages = isCode && rows > 3 && !onCover ? Math.ceil(rows / ROWS) : 0, tocAt = onCover ? 0 : doc.bufferedPageRange().count;
  for (let i = 0; i < tocPages; i++) doc.addPage();
  if (tocPages || onCover) doc.addPage();

  // ---- Agreed answers ----
  let n = 0;
  for (const s of model.sections) {
    ensure(60);
    doc.moveDown(0.4);
    doc.font('bold').fontSize(15).fillColor(COLORS.accent).text(clean(s.topic), left, doc.y, { width });
    doc.moveTo(left, doc.y + 2).lineTo(left + width, doc.y + 2).lineWidth(1).strokeColor(COLORS.accent).stroke();
    doc.moveDown(0.6);

    for (const it of s.items) {
      n++;
      ensure(70);
      mark(0, `${n}. ${it.prompt.replace(/\s+/g, ' ').trim()}`);
      doc.font('bold').fontSize(12).fillColor(COLORS.text)
        .text(`${n}. ${clean(it.prompt.replace(/\s+/g, ' ').trim())}`, left, doc.y, { width });
      if (!it.hideMeta) {
        if (it.status) {
          doc.font('bold').fontSize(8.5).fillColor(BADGE_COLOR[it.status] ?? COLORS.muted)
            .text(`${(STATUS_BADGE[it.status] ?? it.status).toUpperCase()}   `, { continued: true, width });
        }
        doc.font('body').fontSize(8.5).fillColor(COLORS.muted)
          .text(`${fmtDate(it.timestamp)}${it.model ? `   ·   ${it.model}` : ''}${it.files?.length ? `   ·   ${clean(it.files.join(', '))}` : ''}`, { width });
      }
      doc.moveDown(0.4);
      const warn = staleWarning(it);
      if (warn) {
        const top = doc.y;
        const h = doc.font('body').fontSize(9.5).heightOfString(`Check: ${clean(warn)}`, { width: width - 16 }) + 10;
        ensure(h);
        doc.rect(left, doc.y, width, h).fill(COLORS.warnBg);
        doc.fillColor(COLORS.warn).font('bold').fontSize(9.5).text('Check: ', left + 8, doc.y + 5, { continued: true, width: width - 16 });
        doc.font('body').fillColor(COLORS.text).text(clean(warn));
        doc.y = Math.max(doc.y, top + h);
        doc.x = left;
        doc.moveDown(0.4);
      }
      if (it.note) {
        const top = doc.y;
        const h = doc.font('body').fontSize(9.5).heightOfString(`Your note: ${clean(it.note)}`, { width: width - 16 }) + 10;
        ensure(h);
        doc.rect(left, doc.y, width, h).fill(COLORS.note);
        doc.fillColor(COLORS.text).font('bold').fontSize(9.5).text('Your note: ', left + 8, doc.y + 5, { continued: true, width: width - 16 });
        doc.font('body').text(clean(it.note));
        doc.y = Math.max(doc.y, top + h);
        doc.x = left;
        doc.moveDown(0.4);
      }
      parseBlocks(it.answer).forEach((b, i, all) => block(b, all[i + 1]));
      doc.moveDown(0.5);
      ensure(10);
      doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(0.5).strokeColor(COLORS.rule).stroke();
      doc.moveDown(0.8);
    }
  }

  // ---- Appendix: titles only ----
  if (model.reviewTitles.length || model.openTitles.length) {
    ensure(80);
    doc.moveDown(0.6);
    doc.font('bold').fontSize(13).fillColor(COLORS.text).text('Not in this report yet', left, doc.y);
    doc.font('body').fontSize(9).fillColor(COLORS.muted).text('Decide on these in CodeRoof (Agree) to include their answers next time.');
    doc.moveDown(0.4);
    const list = [...model.reviewTitles.map(t => `(needs review)  ${t}`), ...model.openTitles.map(t => `(open)  ${t}`)];
    for (const t of list) {
      ensure(16);
      doc.font('body').fontSize(9.5).fillColor(COLORS.text).text(`•  ${clean(t.replace(/\s+/g, ' ').slice(0, 160))}`, left + 6, doc.y, { width: width - 6 });
    }
  }

  if (model.olderTitles.length) {
    ensure(80);
    doc.moveDown(0.6);
    doc.font('bold').fontSize(13).fillColor(COLORS.text).text('Earlier answers', left, doc.y);
    doc.font('body').fontSize(9).fillColor(COLORS.muted).text('The same command on the same files was asked again — only the newest answer is printed above (titles only).');
    doc.moveDown(0.4);
    for (const t of model.olderTitles) {
      ensure(16);
      doc.font('body').fontSize(9.5).fillColor(COLORS.text).text(`•  (older)  ${clean(t.replace(/\s+/g, ' ').slice(0, 160))}`, left + 6, doc.y, { width: width - 6 });
    }
  }

  if (model.rejectedTitles.length) {
    ensure(80);
    doc.moveDown(0.6);
    doc.font('bold').fontSize(13).fillColor(COLORS.text).text('Left out — you disagreed', left, doc.y);
    doc.font('body').fontSize(9).fillColor(COLORS.muted).text('Code answers you marked as wrong (titles only).');
    doc.moveDown(0.4);
    for (const t of model.rejectedTitles) {
      ensure(16);
      doc.font('body').fontSize(9.5).fillColor(COLORS.text).text(`•  (disagreed)  ${clean(t.replace(/\s+/g, ' ').slice(0, 160))}`, left + 6, doc.y, { width: width - 6 });
    }
  }

  if (model.supersededTitles.length) {
    ensure(80);
    doc.moveDown(0.6);
    doc.font('bold').fontSize(13).fillColor(COLORS.text).text('Decision history', left, doc.y);
    doc.font('body').fontSize(9).fillColor(COLORS.muted).text('Earlier decisions that were replaced by a newer one (titles only).');
    doc.moveDown(0.4);
    for (const t of model.supersededTitles) {
      ensure(16);
      doc.font('body').fontSize(9.5).fillColor(COLORS.text).text(`•  (replaced)  ${clean(t.replace(/\s+/g, ' ').slice(0, 160))}`, left + 6, doc.y, { width: width - 6 });
    }
  }

  toc.filter(t => t.level <= depth).slice(0, onCover ? rows : tocPages * ROWS).forEach((t, i) => {
    if (i % ROWS === 0) { doc.switchToPage(tocAt + i / ROWS); doc.font('bold').fontSize(15).fillColor(COLORS.accent).text(i ? 'Contents, continued' : 'Contents', left, onCover ? coverY : doc.page.margins.top, { lineBreak: false }); }
    const y = (onCover ? coverY : doc.page.margins.top) + 28 + (i % ROWS) * 14.4, x = left + t.level * 14, size = t.level ? 9.5 : 10.5;
    doc.font(t.level === 2 ? 'body' : 'bold').fontSize(size).fillColor(t.level === 1 ? COLORS.accent : COLORS.text);
    let s = t.text;
    while (s.length > 8 && doc.widthOfString(s) > width - 40 - t.level * 14) s = `${s.slice(0, -4).trimEnd()}…`;
    doc.text(s, x, y, { lineBreak: false });
    doc.font('body').fontSize(9.5).fillColor(COLORS.muted).text(String(t.page + 1), left, y, { width, align: 'right' });
    doc.goTo(left, y, width, 13, t.id);
  });

  // ---- Footer on every page ----
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const oldBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('body').fontSize(8).fillColor(COLORS.muted).text(
      `CodeRoof · ${clean(model.projectName)} · page ${i + 1} of ${range.count}`,
      left, doc.page.height - 40, { width, align: 'center', lineBreak: false });
    doc.page.margins.bottom = oldBottom;
  }

  doc.end();
  return done;
}
