// Word (.docx) report with the `docx` library — 0 AI tokens. Same content rules as the PDF.

import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, Packer, PageNumber, Paragraph, ShadingType, TextRun,
} from 'docx';
import { Block, Inline, parseBlocks, parseInline } from './markdown';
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
  if (lang && lang !== 'table' && lang !== 'text') {
    out.push(new Paragraph({ spacing: { before: 80, after: 0 }, children: [new TextRun({ text: lang.toUpperCase(), bold: true, size: 15, color: MUTED })] }));
  }
  const lines = text.split('\n');
  lines.forEach((line, i) => out.push(new Paragraph({
    shading: { type: ShadingType.CLEAR, fill: CODE_BG, color: 'auto' },
    spacing: { before: i === 0 ? 40 : 0, after: i === lines.length - 1 ? 160 : 0, line: 260 },
    indent: { left: 120, right: 120 },
    children: [new TextRun({ text: line || ' ', font: 'Consolas', size: 18 })],
  })));
  return out;
}

function blockParagraphs(b: Block): Paragraph[] {
  switch (b.type) {
    case 'heading':
      return [new Paragraph({ spacing: { before: 160, after: 80 }, children: runs(parseInline(b.text), { bold: true, size: [0, 28, 26, 24, 22, 22, 22][b.level] }) })];
    case 'code':
      return codeParagraphs(b.text, b.lang);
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
      return [new Paragraph({ spacing: { after: 120 }, children: runs(parseInline(b.text)) })];
  }
}

export async function renderDocx(model: ReportModel): Promise<Buffer> {
  const c = model.counts;
  const body: Paragraph[] = [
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

  let n = 0;
  for (const s of model.sections) {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: s.topic, color: ACCENT })] }));
    for (const it of s.items) {
      n++;
      body.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: `${n}. ${it.prompt.replace(/\s+/g, ' ').trim()}` })] }));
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
      for (const b of parseBlocks(it.answer)) body.push(...blockParagraphs(b));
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

  const doc = new Document({
    creator: 'CodeRoof',
    title: `${model.title} — ${model.projectName}`,
    styles: { default: { document: { run: { font: 'Calibri', size: 21 } } } },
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
