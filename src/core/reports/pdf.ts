// PDF report with pdfkit — 0 AI tokens. Answers are printed verbatim; Markdown only controls styling.

import * as fs from 'fs';
import PDFDocument from 'pdfkit';
import { Block, Inline, parseBlocks, parseInline } from './markdown';
import { codeNote, fmtDate, ReportModel, staleWarning, STATUS_BADGE } from './model';

type Doc = PDFKit.PDFDocument;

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
  const clean = makeCleaner(unicode);
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const ensure = (h: number) => { if (doc.y + h > bottom()) doc.addPage(); };

  const inlineRuns = (runs: Inline[], size: number, opts: PDFKit.Mixins.TextOptions = {}) => {
    if (runs.length === 0) return;
    runs.forEach((r, i) => {
      const font: FontKey = r.code ? 'mono' : r.bold ? 'bold' : r.italic ? 'italic' : 'body';
      doc.font(font).fontSize(r.code ? size - 1 : size).fillColor(r.code ? COLORS.accent : COLORS.text);
      doc.text(clean(r.text), { ...opts, continued: i < runs.length - 1 });
    });
  };
  const paragraph = (text: string, size = 10.5, opts: PDFKit.Mixins.TextOptions = {}) => {
    ensure(size * 2);
    doc.x = (opts as { indentX?: number }).indentX ?? left;
    inlineRuns(parseInline(text), size, { width: width - (doc.x - left), lineGap: 2, ...opts });
    doc.moveDown(0.35);
  };

  const codeBlock = (text: string, lang: string) => {
    const size = 8.5;
    const pad = 6;
    doc.font('mono').fontSize(size);
    const lines = clean(text).split('\n');
    if (lang && lang !== 'table' && lang !== 'text') {
      ensure(30);
      doc.font('bold').fontSize(7.5).fillColor(COLORS.muted).text(lang.toUpperCase(), left, doc.y);
      doc.font('mono').fontSize(size);
    }
    doc.y += 2;
    lines.forEach((line, i) => {
      const t = line.length ? line : ' ';
      const h = doc.heightOfString(t, { width: width - pad * 2 }) + (i === 0 || i === lines.length - 1 ? pad / 2 : 0);
      if (doc.y + h > bottom()) doc.addPage();
      const top = doc.y;
      doc.rect(left, top, width, h + 1).fill(COLORS.codeBg); // +1 avoids hairline gaps between lines
      doc.fillColor(COLORS.codeText).font('mono').fontSize(size)
        .text(t, left + pad, top + (i === 0 ? pad / 2 : 0), { width: width - pad * 2 });
      doc.y = top + h;
    });
    doc.x = left;
    doc.moveDown(0.6);
  };

  const block = (b: Block) => {
    switch (b.type) {
      case 'heading': {
        const size = [0, 14, 12.5, 11.5, 11, 10.5, 10.5][b.level];
        ensure(size * 3);
        doc.moveDown(0.3);
        doc.x = left;
        inlineRuns(parseInline(b.text).map(r => ({ ...r, bold: true })), size, { width });
        doc.moveDown(0.25);
        break;
      }
      case 'code': codeBlock(b.text, b.lang); break;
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
      for (const b of parseBlocks(it.answer)) block(b);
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
