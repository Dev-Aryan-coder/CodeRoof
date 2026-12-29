import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { splitBlocks } from '../../src/core/codecheck/blocks';
import { forgetAnswerCode, readSeenCode, tidyCode } from '../../src/core/codeStore';
import { parseSummaries } from '../../src/core/codebase/summaries';
import { explainText, keepSeen, missingBlocks, partOf, planParts, readable, weave } from '../../src/core/explain';
import { renderModel } from '../../src/core/reports/export';
import { parseBlocks } from '../../src/core/reports/markdown';
import { buildReportModel, codeAnswerKey } from '../../src/core/reports/model';
import { maskCode } from '../../src/core/sanitizer';
import { Turn } from '../../src/core/types';

const APP = `const express = require('express');

let nextId = 1;
const todos = [];

// Puts a task at the end
function addTodo(title) {
  const t = { id: nextId++, title };
  todos.push(t);
  return t;
}

app.get('/todos', (req, res) => {
  res.json(todos);
});

module.exports = { addTodo };
`;
const file = { path: 'src/app.js', text: APP };
const turn = (o: Partial<Turn>): Turn => ({ id: 's:1', sessionId: 's', stepIndex: 1, timestamp: new Date(Date.now() + 5000).toISOString(), capturedAt: new Date(Date.now() + 5000).toISOString(), prompt: '/codeunderstand src/app.js', answer: '', status: 'OPEN', kind: 'codeunderstand', files: ['src/app.js'], inputTokens: 0, outputTokens: 0, toolCalls: 0, model: null, note: null, ...o } as Turn);

let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-explain-')); fs.mkdirSync(path.join(root, 'src')); fs.writeFileSync(path.join(root, 'src/app.js'), APP); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** Every line with text is in exactly one block. */
function gapless(rel: string, src: string) {
  const seen = new Map<number, number>();
  for (const b of splitBlocks(rel, src)) for (let i = b.from; i <= b.to; i++) seen.set(i, (seen.get(i) ?? 0) + 1);
  src.split('\n').forEach((l, i) => { if (l.trim()) expect(seen.get(i + 1), `${rel} L${i + 1}: ${l}`).toBe(1); });
}

describe('cutting a file into blocks', () => {
  it('names functions, addresses and settings, and keeps the comment with its function', () => {
    expect(splitBlocks('src/app.js', APP).map(b => [b.from, b.to, b.title])).toEqual([
      [1, 1, 'imports'], [3, 4, 'nextId, todos'], [6, 11, 'addTodo()'], [13, 15, 'GET /todos'], [17, 17, 'exports'],
    ]);
  });
  it('Python: decorators belong to the function, the start of the program is no function', () => {
    const py = 'import os\n\n@router.get("/items/{id}")\ndef read_item(id: int):\n    if id:\n        return id\n\n\nif __name__ == "__main__":\n    main()\n';
    expect(splitBlocks('a.py', py).map(b => b.title)).toEqual(['imports', 'GET /items/{id} · read_item()', 'start of the program']);
  });
  it('decorators over several lines stay with what they decorate', () => {
    expect(splitBlocks('a.py', '@router.get(\n    "/users",\n    tags=["x"],\n)\ndef read_users():\n    return 1\n').map(b => [b.from, b.to])).toEqual([[1, 6]]);
    expect(splitBlocks('a.ts', "@Component({\n  selector: 'x',\n})\nexport class X {\n  a = 1;\n}\n").map(b => [b.from, b.to, b.title])).toEqual([[1, 6, 'class X']]);
  });
  it('no line of our own source code is lost or counted twice', () => {
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const f of walk(path.join(__dirname, '../../src')).filter(x => x.endsWith('.ts'))) gapless(f, fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  }, 20_000);
});

describe('codecheck --explain', () => {
  it('gives numbered code for every block and says where names are used', () => {
    fs.writeFileSync(path.join(root, 'src/server.js'), "const { addTodo } = require('./app');\naddTodo('milk');\n");
    const out = explainText(root, ['src/app.js']);
    expect(out).toContain('part 1 of 1, 5 blocks');
    expect(out).toContain('**Files:** src/app.js');
    expect(out).toContain('Loaded by: src/server.js');
    expect(out).toContain('#### L6–11 · addTodo()\n`addTodo` is named at: src/app.js:17, src/server.js:2');
    expect(out).toContain(' 7 | function addTodo(title) {');
  });
  it('long code comes in parts that together hold every block', () => {
    const big = Array.from({ length: 60 }, (_, i) => `function f${i}(a) {\n  const b = a + ${i};\n  return b * 2;\n}\n`).join('\n');
    const parts = planParts([{ path: 'big.js', text: big }]);
    expect(parts.length).toBe(2);
    expect(parts.flat().length).toBe(60);
    fs.writeFileSync(path.join(root, 'big.js'), big);
    expect(explainText(root, ['big.js'])).toContain('/codeunderstand big.js part 2');
    expect(explainText(root, ['big.js', 'part', '2'])).toContain('part 2 of 2');
    expect(partOf(['a.js', 'part', '3'])).toEqual({ names: ['a.js'], part: 3 });
    expect(partOf(['src/part1.js'])).toEqual({ names: ['src/part1.js'], part: 1 });
  });
  it('hides written-out secrets, but not the code around them', () => {
    const made = ['Abc', 'd1234', 'xyz'].join('');
    expect(maskCode(`const DB_PASSWORD = '${made}';\nconst p = process.env.SECRET || '${made}';\nconst token = readToken(req);`))
      .toBe("const DB_PASSWORD = '[HIDDEN]';\nconst p = process.env.SECRET || '[HIDDEN]';\nconst token = readToken(req);");
    expect(maskCode('a\n-----BEGIN PRIVATE KEY-----\nxx\nyy\n-----END PRIVATE KEY-----\nb').split('\n')).toHaveLength(6);
  });
});

const GOOD = '**Files:** src/app.js\n\n### src/app.js\n\n#### L3–4 · nextId, todos\n\nSettings.\n\n#### L6–11 · addTodo()\n\nAdds. See [app.js](file:///C:/Users/me/app.js#L6).\n\n#### L13–15 · GET /todos\n\nLists.';

describe('the code next to the explanation', () => {
  it('puts the real lines under each heading and removes links to a computer', () => {
    const w = weave(GOOD, [file]);
    expect(w).toContain('#### L6–11 · addTodo()\n\n```js\n 6 | // Puts a task at the end\n 7 | function addTodo(title) {');
    expect(w).toContain('See app.js.');
    expect(w).not.toContain('Not explained yet');
  });
  it('names the pieces that the AI left out', () => {
    const half = GOOD.replace(/#### L6–11[\s\S]*?(?=#### L13)/, '');
    expect(missingBlocks(half, [file]).map(m => m.block.title)).toEqual(['addTodo()']);
    expect(weave(half, [file])).toContain('## Not explained yet');
    // An answer in parts is not blamed for the other parts.
    expect(missingBlocks('**Files:** src/app.js\n**Part:** 2 of 2\n\n#### L13–15 · GET /todos\n\nx', [file])).toEqual([]);
  });
  it('leaves old answers without such headings, fences and wrong line numbers alone', () => {
    const old = '## Step by step\n### src/app.js\n- `L6–11` adds';
    expect(weave(old, [file])).toBe(old);
    const fenced = '```md\n#### L6–11 · x\n```\n#### L900–950 · y';
    expect(weave(fenced, [file], false)).toBe(fenced);
  });
  it('code that the AI copied itself is not shown twice', () => {
    const w = weave('#### L3–4 · a\n\n```js\nlet nextId = 1;\nconst todos = [];\n```\n\nText', [file], false);
    expect(w.match(/let nextId/g)).toHaveLength(1);
    expect(w).toContain('Text');
  });
  it('review: the small function around the named line', () => {
    expect(weave('### 1. src/app.js:9 — no limit\n\nText', [file], false)).toContain(' 7 | function addTodo(title) {');
  });
});

describe('explained code is kept', () => {
  it('stays right when the file changes, and goes with the answer', () => {
    const t = turn({ answer: GOOD });
    keepSeen(root, t);
    fs.writeFileSync(path.join(root, 'src/app.js'), '// new\n');
    tidyCode(root, undefined, true);
    expect(readable(root, t)).toContain(' 7 | function addTodo(title) {');
    forgetAnswerCode(root, t.id);
    expect(readSeenCode(root, t.id)).toBeNull();
  });
  it('a file saved after the question gets no code: the lines may not fit', () => {
    const t = turn({ answer: GOOD, timestamp: new Date(Date.now() - 60_000).toISOString() });
    keepSeen(root, t);
    expect(readable(root, t)).toBe(GOOD);
  });
  it('part 2 does not replace part 1', () => {
    expect(codeAnswerKey(turn({}))).not.toBe(codeAnswerKey(turn({ prompt: '/codeunderstand src/app.js part 2' })));
    expect(codeAnswerKey(turn({}))).toBe(codeAnswerKey(turn({ prompt: '/codeunderstand ./src/app.js' })));
  });
});

describe('reports with code', () => {
  it('Code Report: code, contents and Hindi text in PDF, Word and Markdown', async () => {
    const t = turn({ answer: `${GOOD}\n\n**New idea — सूची:** एक list.\n\n## Words\n| Word | Meaning |\n|---|---|\n| a | \`x|y\` b |` });
    const m = buildReportModel([t], 'p', new Date(), 'code', { readable: x => readable(root, x) });
    expect(m.sections[0].items[0].answer).toContain(' 7 | function addTodo');
    expect((await renderModel(m, 'pdf')).subarray(0, 4).toString()).toBe('%PDF');
    expect((await renderModel(m, 'docx')).length).toBeGreaterThan(5000);
    expect((await renderModel(m, 'md')).toString()).toContain('```js');
  }, 20_000);
  it('tables: a line inside code does not divide cells', () => {
    expect(parseBlocks('| a | b |\n|---|---|\n| `x|y` | c \\| d |\n| only |')).toEqual([{ type: 'table', rows: [['a', 'b'], ['`x|y`', 'c | d'], ['only', '']] }]);
  });
  it('codebase summaries keep the headings of code blocks', () => {
    expect(parseSummaries('### a.js\nText\n#### L1 · x\nMore\n### b.js\nB\n## End')).toEqual([{ path: 'a.js', text: 'Text\n#### L1 · x\nMore' }, { path: 'b.js', text: 'B' }]);
  });
});
