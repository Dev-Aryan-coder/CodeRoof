import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectProject, installTools } from '../../src/core/install';
import { coderoofPaths } from '../../src/core/paths';
import { buildReportModel, renderMarkdownReport } from '../../src/core/reports/model';
import { LedgerStore } from '../../src/core/store';
import { renderSummary, writeSummary } from '../../src/core/summary';
import { Turn, TurnStatus } from '../../src/core/types';

const DIST = path.join(__dirname, '../../dist');
let n = 0;
function turn(status: TurnStatus, prompt: string, answer: string): Turn {
  n++;
  const ts = new Date(Date.UTC(2026, 11, 21, 10, n)).toISOString();
  return {
    id: `s:${n * 2}`, sessionId: 's', stepIndex: n * 2, answerStepIndex: n * 2 + 1, timestamp: ts,
    prompt, answer, model: 'gemini', inputTokens: 10, outputTokens: 5, toolCalls: 0,
    status, source: 'manual', confidence: 1, reason: null, topic: null,
    supersededById: null, supersedeSuggestion: null, note: null, capturedAt: ts, updatedAt: ts,
  };
}
const TURNS = [
  turn('AGREED', 'use postgres for the db', 'AGREED_TEXT: Postgres it is.'),
  turn('SUPERSEDED', 'use sqlite for the db', 'SUPERSEDED_TEXT: sqlite.'),
  turn('DISAGREED', 'store passwords plain?', 'DISAGREED_TEXT: no.'),
  turn('OPEN', 'which host?', 'OPEN_TEXT: maybe.'),
];
const CODE_TURN: Turn = { ...turn('AGREED', '/codeunderstand src/app.ts', '**Files:** src/app.ts\n\n## What it does\nCODE_TEXT adds numbers.'), kind: 'codeunderstand', files: ['src/app.ts'] };

describe('summary.md', () => {
  it('counts + latest decisions, newest first, no answer text', () => {
    const s = renderSummary(TURNS, 'demo', false);
    expect(s).toContain('**1 agreed** · 1 disagreed · 1 open · 0 need review · 1 replaced · 4 total');
    expect(s).toContain('recording PAUSED');
    expect(s.indexOf('store passwords plain?')).toBeLessThan(s.indexOf('use postgres for the db'));
    expect(s).not.toContain('which host?'); // open = not a decision
    expect(s).not.toContain('_TEXT');
  });
});

describe('report: decision history appendix', () => {
  it('replaced decisions appear as titles only', () => {
    const md = renderMarkdownReport(buildReportModel(TURNS, 'demo'));
    expect(md).toContain('## Decision history');
    expect(md).toContain('↺ use sqlite for the db');
    expect(md).not.toContain('SUPERSEDED_TEXT');
    expect(md).toContain('AGREED_TEXT: Postgres it is.');
  });
});

// Needs `npm run build` first (like the hook end-to-end test).
describe('CLI installed into the project (node .coderoof/bin/coderoof.js …)', () => {
  let root: string;
  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-cli-'));
    connectProject(root, path.join(DIST, 'hook.js'));
    const t = installTools(root, DIST);
    expect(t.cli).toBe(true);
    expect(t.skills.installed).toContain('report-pdf'); // skills/ ships next to dist/
    const store = new LedgerStore(root).load();
    for (const t of [...TURNS, CODE_TURN]) store.upsert(t);
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src', 'app.ts'), 'export function add(a: number, b: number) {\n  return a + b;\n}\n');
    store.save();
  });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  const cli = (...args: string[]) =>
    execFileSync(process.execPath, [coderoofPaths(root).cliScript, ...args], { cwd: os.tmpdir(), encoding: 'utf8' });

  it('finds its own project without arguments and builds the PDF', () => {
    const out = cli('pdf');
    expect(out).toContain('1 agreed answers');
    const pdf = path.join(root, 'coderoof-reports', 'CodeRoof-Report.pdf');
    expect(fs.readFileSync(pdf).subarray(0, 5).toString()).toBe('%PDF-');
  }, 30000);

  it('status and summary (summary also refreshes .coderoof/summary.md)', () => {
    expect(cli('status')).toMatch(/Recording:\s+ON[\s\S]*5 \(2 agreed, 1 disagreed, 1 open, 0 need review\)/);
    fs.rmSync(coderoofPaths(root).summary, { force: true });
    expect(cli('summary')).toContain('use postgres for the db');
    expect(fs.existsSync(coderoofPaths(root).summary)).toBe(true);
  });

  it('codecheck + Code Report PDF (Phase 12)', async () => {
    expect(cli('codecheck', 'src/app.ts')).toContain('| src/app.ts | 4 | 1 | add (3) |');
    expect(cli('codereport')).toContain('## Code answers in the Code Report (1 · 1 agreed)');
    expect(cli('codereport', 'pdf')).toContain('(1 code answers, 1 agreed, 0 AI tokens)');
    const pdf = path.join(root, 'coderoof-reports', 'CodeRoof-Code-Report.pdf');
    expect(fs.readFileSync(pdf).subarray(0, 5).toString()).toBe('%PDF-');
    expect(cli('codereport', 'md') && fs.readFileSync(path.join(root, 'coderoof-reports', 'CodeRoof-Code-Report.md'), 'utf8')).toContain('CODE_TEXT');
    // The main report leaves it out and points to the Code Report.
    cli('md');
    const main = fs.readFileSync(path.join(root, 'coderoof-reports', 'CodeRoof-Report.md'), 'utf8');
    expect(main).not.toContain('CODE_TEXT');
    expect(main).toContain('in the Code Report');
  }, 30000);

  it('writeSummary never throws on a bad folder', () => {
    expect(writeSummary(path.join(root, 'missing', 'x'), TURNS, true)).toBe(false);
  });
});
