import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { exportReport, renderReport } from '../../src/core/reports/export';
import { parseBlocks, parseInline } from '../../src/core/reports/markdown';
import { buildReportModel, renderMarkdownReport, topicLabel } from '../../src/core/reports/model';
import { Turn, TurnStatus } from '../../src/core/types';

let n = 0;
function turn(status: TurnStatus, prompt: string, answer: string, extra: Partial<Turn> = {}): Turn {
  n++;
  return {
    id: `s:${n}`, sessionId: 's', stepIndex: n * 2, answerStepIndex: n * 2 + 1,
    timestamp: new Date(Date.UTC(2026, 11, 21, 10, n)).toISOString(),
    prompt, answer, model: 'gemini', inputTokens: 100, outputTokens: 10, toolCalls: 0,
    status, source: 'manual', confidence: 1, reason: null, topic: null,
    supersededById: null, supersedeSuggestion: null, note: null,
    capturedAt: '', updatedAt: '', ...extra,
  };
}

const AGREED_ANSWER = 'Use **`StringBuilder`** like this:\n\n```java\nnew StringBuilder(s).reverse().toString();\n```\n\n- fast\n- simple';
const turns = [
  turn('AGREED', 'reverse a string in java', AGREED_ANSWER, { note: 'clear', topic: 'string-reverse' }),
  turn('DISAGREED', 'what is post', 'SECRET_DISAGREED_TEXT'),
  turn('OPEN', 'what is json', 'SECRET_OPEN_TEXT'),
  turn('NEEDS_REVIEW', 'unsure one', 'SECRET_REVIEW_TEXT'),
  turn('SUPERSEDED', 'old db choice', 'SECRET_SUPERSEDED_TEXT', { topic: 'database' }),
  turn('AGREED', 'use postgres', 'Postgres it is.', { topic: 'database' }),
];

describe('report content rules', () => {
  const m = buildReportModel(turns, 'demo');

  it('contains ONLY agreed answers, grouped by topic', () => {
    expect(m.agreedCount).toBe(2);
    expect(m.sections.map(s => s.topic)).toEqual(['String Reverse', 'Database']);
    const all = JSON.stringify(m.sections);
    for (const hidden of ['SECRET_DISAGREED_TEXT', 'SECRET_OPEN_TEXT', 'SECRET_REVIEW_TEXT', 'SECRET_SUPERSEDED_TEXT']) {
      expect(all).not.toContain(hidden);
    }
  });

  it('keeps the agreed answer verbatim', () => {
    expect(m.sections[0].items[0].answer).toBe(AGREED_ANSWER);
    expect(renderMarkdownReport(m)).toContain(AGREED_ANSWER);
  });

  it('lists open / needs-review as titles only', () => {
    expect(m.openTitles).toEqual(['what is json']);
    expect(m.reviewTitles).toEqual(['unsure one']);
  });

  it('topic labels', () => {
    expect(topicLabel(null)).toBe('General');
    expect(topicLabel('rest-api')).toBe('Rest Api');
  });
});

describe('markdown reader', () => {
  it('splits headings, code, lists, tables and paragraphs', () => {
    const b = parseBlocks('# Title\n\nSome text\nmore text\n\n```js\nx()\n```\n1. one\n2. two\n\n| a | b |\n|---|---|\n| 1 | 2 |');
    expect(b.map(x => x.type)).toEqual(['heading', 'para', 'code', 'list', 'table']);
    expect(b[4]).toEqual({ type: 'table', rows: [['a', 'b'], ['1', '2']] });
    expect(b[1]).toEqual({ type: 'para', text: 'Some text more text' });
    expect(b[2]).toEqual({ type: 'code', lang: 'js', text: 'x()' });
    expect(b[3]).toMatchObject({ ordered: true, items: ['one', 'two'] });
  });

  it('bold containing inline code (bug seen in the first real PDF)', () => {
    expect(parseInline('The **`GET` method** works')).toEqual([
      { text: 'The ' },
      { text: 'GET', code: true, bold: true },
      { text: ' method', bold: true },
      { text: ' works' },
    ]);
  });

  it('links keep their URL', () => {
    expect(parseInline('see [docs](https://x.dev)')).toEqual([{ text: 'see ' }, { text: 'docs (https://x.dev)' }]);
  });
});

describe('file export', () => {
  let root: string;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-rep-')); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('builds a real PDF and DOCX', async () => {
    const pdf = await renderReport(turns, 'demo', 'pdf');
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const docx = await renderReport(turns, 'demo', 'docx');
    expect(docx.subarray(0, 2).toString()).toBe('PK'); // .docx is a zip
  }, 30000);

  it('a report with no agreed answers still works', async () => {
    const pdf = await renderReport([turn('OPEN', 'q', 'a')], 'demo', 'pdf');
    expect(pdf.length).toBeGreaterThan(1000);
  }, 30000);

  it('updates the SAME file each time (CodeRoof-Report.md)', async () => {
    const a = await exportReport(turns.slice(0, 1), root, 'md');
    const b = await exportReport(turns, root, 'md');
    expect(a.file).toBe(b.file);
    expect(path.basename(b.file)).toBe('CodeRoof-Report.md');
    expect(fs.readFileSync(b.file, 'utf8')).toContain('Postgres it is.');
    expect(b.agreed).toBe(2);
  });
});
