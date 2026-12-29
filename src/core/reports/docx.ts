// Word (.docx) report with the `docx` library — 0 AI tokens. Same content rules as the PDF.

import {
  AlignmentType, Bookmark, BorderStyle, Document, Footer, HeadingLevel, InternalHyperlink, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';
import { Block, Inline, LINE_NO, parseBlocks, parseInline, plainText } from './markdown';
import { codeNote, fmtDate, ReportModel, staleWarning, STATUS_BADGE } from './model';

const ACCENT = '2F6F4F';
const BADGE: Partial<Record<string, string>> = { AGREED: '2F6F4F', OPEN: '656D76', NEEDS_REVIEW: '9A6700' };
const MUTED = '656D76';
const CODE_BG = 'F2F4F6';
const NOTE_BG = 'FFF8E5';

const runs = (inl: Inline[], extra: { bold?: boolean; italics?: boolean; size?: number } = {}) =>
  inl.map(r => new TextRun({
    text: r.text,
    bold: r.bold || extra.bold,
    italics: r.italic || extra.italics,
    font: r.code ? 'Consolas' : undefined,
    color: r.code ? ACCENT : undefined,
    size: extra.size,
  }));

function codeParagraphs(text: string, lang: string): Paragraph[] {
  const out: Paragraph[] = [];
  const lines = text.split('\n'), withNumbers = LINE_NO.test(lines[0]);
  if (lang && lang !== 'table' && lang !== 'text' && !withNumbers) {
    out.push(new Paragraph({ spacing: { before: 80, after: 0 }, children: [new TextRun({ text: lang.toUpperCase(), bold: true, size: 15, color: MUTED })] }));
  }
  lines.forEach((line, i) => out.push(new Paragraph({
    shading: { type: ShadingType.CLEAR, fill: CODE_BG, color: 'auto' },
    spacing: { before: i === 0 ? 40 : 0, after: i === lines.length - 1 ? 160 : 0, line: 260 },
    indent: { left: 120, right: 120 },
    children: (() => { const no = withNumbers ? LINE_NO.exec(line) : null; return no ? [new TextRun({ text: `${no[1]} `, font: 'Consolas', size: 18, color: MUTED }), new TextRun({ text: no[2] ?? '', font: 'Consolas', size: 18 })] : [new TextRun({ text: line || ' ', font: 'Consolas', size: 18 })]; })(),
  })));
  return out;
}

function tableOf(rows: string[][]): Table {
  const longest = rows[0].map((_, c) => Math.min(60, Math.max(8, ...rows.map(r => plainText(r[c]).length)))), sum = longest.reduce((a, b) => a + b, 0), w = longest.map(n => Math.round((9000 * n) / sum));
  const line = { style: BorderStyle.SINGLE, size: 4, color: 'D0D7DE' };
  return new Table({
    width: { size: 9000, type: WidthType.DXA }, columnWidths: w,
    borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line },
    rows: rows.map((r, i) => new TableRow({ tableHeader: i === 0, cantSplit: true, children: r.map((cell, c) => new TableCell({
      width: { size: w[c], type: WidthType.DXA }, margins: { top: 60, bottom: 60, left: 100, right: 100 },
      ...(i === 0 ? { shading: { type: ShadingType.CLEAR, fill: CODE_BG, color: 'auto' } } : {}),
      children: [new Paragraph({ children: runs(parseInline(cell), { bold: i === 0, size: 19 }) })],
    })) })),
  });
}

/** Headings of a Code Report get a mark, so that the contents can point to them. */
interface Toc { level: 0 | 1 | 2; text: string; id: string }
const LEVELS = { 3: HeadingLevel.HEADING_3, 4: HeadingLevel.HEADING_4 } as const;

function blockParagraphs(b: Block, toc?: Toc[]): (Paragraph | Table)[] {
  switch (b.type) {
    case 'heading':
      if (toc && (b.level === 3 || b.level === 4)) {
        const id = `c${toc.length}`;
        toc.push({ level: b.level === 3 ? 1 : 2, text: plainText(b.text), id });
        return [new Paragraph({ heading: LEVELS[b.level], keepNext: true, spacing: { before: 260, after: 80 }, children: [new Bookmark({ id, children: runs(parseInline(b.text), { bold: true, size: b.level === 3 ? 26 : 23 }) })] })];
      }
      return [new Paragraph({ spacing: { before: 160, after: 80 }, children: runs(parseInline(b.text), { bold: true, size: [0, 28, 26, 24, 22, 22, 22][b.level] }) })];
    case 'code':
      return codeParagraphs(b.text, b.lang);
    case 'table':
      return [tableOf(b.rows), new Paragraph({ spacing: { after: 80 }, children: [] })];
    case 'list':
      return b.items.map((item, i) => new Paragraph({
        indent: { left: 480, hanging: 300 },
        spacing: { after: 60 },
        children: [new TextRun({ text: b.ordered ? `${i + 1}.\t` : '•\t' }), ...runs(parseInline(item))],
      }));
    case 'quote':
      return [new Paragraph({
        indent: { left: 360 },
        border: { left: { style: BorderStyle.SINGLE, size: 12, color: 'D0D7DE', space: 8 } },
        children: runs(parseInline(b.text), { italics: true }),
      })];
    case 'rule':
      return [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D0D7DE', space: 1 } }, children: [] })];
    default:
      if (/^\*\*(?:New idea|Naya idea|नया)/i.test(b.text)) return [new Paragraph({ spacing: { after: 120 }, indent: { left: 240 }, border: { left: { style: BorderStyle.SINGLE, size: 18, color: ACCENT, space: 8 } }, children: runs(parseInline(b.text)) })];
      return [new Paragraph({ spacing: { after: 120 }, children: runs(parseInline(b.text)) })];
  }
}

export async function renderDocx(model: ReportModel): Promise<Buffer> {
  const c = model.counts;
  const toc: Toc[] | undefined = model.variant === 'main' ? undefined : [];
  const body: (Paragraph | Table)[] = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: model.title, color: ACCENT })] }),
    new Paragraph({ children: [new TextRun({ text: model.projectName, size: 28 })] }),
    new Paragraph({
      spacing: { after: 200 },
      children: [new TextRun({ text: `Generated ${fmtDate(model.generatedAt)}  ·  Chats from ${fmtDate(model.from)} to ${fmtDate(model.to)}`, color: MUTED, size: 18 })],
    }),
    new Paragraph({
      shading: { type: ShadingType.CLEAR, fill: CODE_BG, color: 'auto' },
      spacing: { after: 120 },
      children: [
        new TextRun({ text: `${c.AGREED} agreed`, bold: true, color: ACCENT, size: 24 }),
        new TextRun({ text: `   ·   ${c.DISAGREED} disagreed   ·   ${c.OPEN} open   ·   ${c.NEEDS_REVIEW} need review`, size: 22 }),
      ],
    }),
    new Paragraph({
      spacing: { after: 240 },
      children: [new TextRun({ text: model.intro, italics: true, color: MUTED, size: 19 })],
    }),
  ];

  if (model.codeCount) body.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: codeNote(model), size: 19 })] }));
  if (model.itemCount === 0) body.push(new Paragraph({ children: [new TextRun(model.emptyText)] }));

  const tocAt = body.length;
  let n = 0;
  for (const s of model.sections) {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: s.topic, color: ACCENT })] }));
    for (const it of s.items) {
      n++;
      body.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: (() => { const text = `${n}. ${it.prompt.replace(/\s+/g, ' ').trim()}`; if (!toc) return [new TextRun({ text })]; const id = `c${toc.length}`; toc.push({ level: 0, text, id }); return [new Bookmark({ id, children: [new TextRun({ text })] })]; })() }));
      if (!it.hideMeta) body.push(new Paragraph({
        spacing: { after: 120 },
        children: [
          ...(it.status ? [new TextRun({ text: `${(STATUS_BADGE[it.status] ?? it.status).toUpperCase()}   `, bold: true, color: BADGE[it.status] ?? MUTED, size: 17 })] : []),
          new TextRun({ text: `${fmtDate(it.timestamp)}${it.model ? `  ·  ${it.model}` : ''}${it.files?.length ? `  ·  ${it.files.join(', ')}` : ''}`, color: MUTED, size: 17 }),
        ],
      }));
      const warn = staleWarning(it);
      if (warn) {
        body.push(new Paragraph({
          shading: { type: ShadingType.CLEAR, fill: 'FFF1D6', color: 'auto' },
          spacing: { after: 120 },
          children: [new TextRun({ text: 'Check: ', bold: true, color: '9A6700' }), new TextRun(warn)],
        }));
      }
      if (it.note) {
        body.push(new Paragraph({
          shading: { type: ShadingType.CLEAR, fill: NOTE_BG, color: 'auto' },
          spacing: { after: 120 },
          children: [new TextRun({ text: 'Your note: ', bold: true }), new TextRun(it.note)],
        }));
      }
      for (const b of parseBlocks(it.answer)) body.push(...blockParagraphs(b, toc));
      body.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D0D7DE', space: 1 } }, spacing: { after: 240 }, children: [] }));
    }
  }

  if (model.reviewTitles.length || model.openTitles.length) {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Not in this report yet')] }));
    body.push(new Paragraph({ children: [new TextRun({ text: 'Decide on these in CodeRoof (Agree) to include their answers next time.', color: MUTED, size: 18 })] }));
    for (const t of [...model.reviewTitles.map(x => `(needs review)  ${x}`), ...model.openTitles.map(x => `(open)  ${x}`)]) {
      body.push(new Paragraph({ indent: { left: 360, hanging: 240 }, children: [new TextRun(`•\t${t.replace(/\s+/g, ' ').slice(0, 160)}`)] }));
    }
  }

  if (model.olderTitles.length) {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Earlier answers')] }));
    body.push(new Paragraph({ children: [new TextRun({ text: 'The same command on the same files was asked again — only the newest answer is printed above (titles only).', color: MUTED, size: 18 })] }));
    for (const t of model.olderTitles) {
      body.push(new Paragraph({ indent: { left: 360, hanging: 240 }, children: [new TextRun(`•\t(older)  ${t.replace(/\s+/g, ' ').slice(0, 160)}`)] }));
    }
  }

  if (model.rejectedTitles.length) {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Left out — you disagreed')] }));
    body.push(new Paragraph({ children: [new TextRun({ text: 'Code answers you marked as wrong (titles only).', color: MUTED, size: 18 })] }));
    for (const t of model.rejectedTitles) {
      body.push(new Paragraph({ indent: { left: 360, hanging: 240 }, children: [new TextRun(`•\t(disagreed)  ${t.replace(/\s+/g, ' ').slice(0, 160)}`)] }));
    }
  }

  if (model.supersededTitles.length) {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Decision history')] }));
    body.push(new Paragraph({ children: [new TextRun({ text: 'Earlier decisions that were replaced by a newer one (titles only).', color: MUTED, size: 18 })] }));
    for (const t of model.supersededTitles) {
      body.push(new Paragraph({ indent: { left: 360, hanging: 240 }, children: [new TextRun(`•\t(replaced)  ${t.replace(/\s+/g, ' ').slice(0, 160)}`)] }));
    }
  }

  if (toc && toc.length > 3) {
    const depth = toc.length > 200 ? 1 : 2;
    body.splice(tocAt, 0, new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun({ text: 'Contents', color: ACCENT })] }),
      ...toc.filter(t => t.level <= depth).map(t => new Paragraph({
        indent: { left: t.level * 280 }, spacing: { after: 30 },
        children: [new InternalHyperlink({ anchor: t.id, children: [new TextRun({ text: t.text.slice(0, 90), bold: t.level < 2, color: t.level === 1 ? ACCENT : undefined, size: 20 })] })],
      })), new Paragraph({ pageBreakBefore: true, children: [] }));
  }

  const doc = new Document({
    creator: 'CodeRoof',
    title: `${model.title} — ${model.projectName}`,
    styles: { default: { document: { run: { font: 'Calibri', size: 21 } }, heading2: { run: { color: '1F2328', bold: true, size: 26 } }, heading3: { run: { color: ACCENT, bold: true } }, heading4: { run: { color: '1F2328', bold: true, italics: false } } } },
    sections: [{
      properties: {},
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: `CodeRoof · ${model.projectName} · page `, color: MUTED, size: 16 }),
              new TextRun({ children: [PageNumber.CURRENT], color: MUTED, size: 16 }),
              new TextRun({ text: ' of ', color: MUTED, size: 16 }),
              new TextRun({ children: [PageNumber.TOTAL_PAGES], color: MUTED, size: 16 })],
          })],
        }),
      },
      children: body,
    }],
  });
  return Packer.toBuffer(doc);
}
