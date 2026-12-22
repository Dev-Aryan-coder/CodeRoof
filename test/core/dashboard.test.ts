import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { applyVerdict } from '../../src/core/classifier/chain';
import { acceptableSuggestions, buildDashboardState, buildRecap, chatTitles, MAX_ANSWER_CHARS, readSentToday, snapshotOf } from '../../src/core/dashboard';
import { isChatter, setManualStatus } from '../../src/core/ledgerOps';
import { buildReportModel } from '../../src/core/reports/model';
import { LedgerStore } from '../../src/core/store';
import { coderoofPaths } from '../../src/core/paths';
import { Turn, TurnStatus } from '../../src/core/types';

function turn(n: number, status: TurnStatus, extra: Partial<Turn> = {}): Turn {
  const ts = new Date(Date.UTC(2026, 11, 21, 10, n)).toISOString();
  return {
    id: `s:${n}`, sessionId: 's', stepIndex: n, answerStepIndex: n + 1, timestamp: ts, prompt: `q${n}`, answer: `a${n}`,
    model: 'm', inputTokens: 3, outputTokens: 4, toolCalls: 0, status, source: 'rules', confidence: 0.9, reason: null,
    topic: null, supersededById: null, supersedeSuggestion: null, note: null, capturedAt: ts, updatedAt: ts, ...extra,
  };
}

const account = { signedIn: false, email: null, plan: null, used: null, limit: null, state: 'signed-out' };

describe('dashboard state', () => {
  it('newest first, counts, code count, capped answers', () => {
    const turns = [
      turn(1, 'AGREED'),
      turn(3, 'NEEDS_REVIEW', { kind: 'codereview', files: ['src/a.ts'] }),
      turn(2, 'OPEN', { answer: 'x'.repeat(MAX_ANSWER_CHARS + 10) }),
    ];
    const s = buildDashboardState(turns, {
      project: 'demo', recording: true, classifierMode: 'auto', classifierDescription: 'Rules + Local AI',
      account, sentToday: [],
    });
    expect(s.turns.map(t => t.id)).toEqual(['s:3', 's:2', 's:1']);
    expect(s.counts).toMatchObject({ AGREED: 1, OPEN: 1, NEEDS_REVIEW: 1 });
    expect(s.total).toBe(3);
    expect(s.codeCount).toBe(1);
    expect(s.turns[0]).toMatchObject({ kind: 'codereview', files: ['src/a.ts'], tokens: 7 });
    expect(s.turns[1].answer.length).toBe(MAX_ANSWER_CHARS);
    expect(s.turns[1].answerTruncated).toBe(true);
    expect(s.commands.map(c => c.name)).toContain('/codeunderstand');
  });

  it("reads today's sent-log only, newest first, never throws", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-dash-'));
    try {
      expect(readSentToday(root)).toEqual([]);
      fs.mkdirSync(path.dirname(coderoofPaths(root).sentLog), { recursive: true });
      const now = new Date(2026, 11, 21, 15, 0);
      const line = (d: Date, a: string) => JSON.stringify({ ts: d.toISOString(), provider: 'coderoof-ai', payload: { answer: a, next: 'thanks' } });
      fs.writeFileSync(coderoofPaths(root).sentLog, [
        line(new Date(2026, 11, 20, 9), 'yesterday'),
        line(new Date(2026, 11, 21, 9), 'first'),
        'not json',
        line(new Date(2026, 11, 21, 11), 'second'),
      ].join('\n') + '\n');
      const s = readSentToday(root, now);
      expect(s.map(e => e.preview)).toEqual(['second → thanks', 'first → thanks']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('recap', () => {
  it('nothing changed → no popup', () => {
    const turns = [turn(1, 'AGREED'), turn(2, 'OPEN')];
    expect(buildRecap(turns, snapshotOf(turns))).toBeNull();
  });

  it('counts new answers, new decisions and the review backlog', () => {
    const before = [turn(1, 'OPEN'), turn(2, 'NEEDS_REVIEW')];
    const now = [turn(1, 'AGREED'), turn(2, 'NEEDS_REVIEW'), turn(3, 'NEEDS_REVIEW'), turn(4, 'DISAGREED')];
    const r = buildRecap(now, snapshotOf(before))!;
    expect(r).toMatchObject({ newAnswers: 2, newAgreed: 1, newDisagreed: 1, needReview: 2 });
    expect(r.text).toBe('CodeRoof: 2 new answers · 1 agreed · 1 disagreed · 2 need your review');
  });

  it('an unchanged review backlog alone does not repeat the popup', () => {
    const turns = [turn(1, 'NEEDS_REVIEW')];
    expect(buildRecap(turns, snapshotOf(turns))).toBeNull();
  });
});

describe('less manual work', () => {
  it('small talk = "hi"/"thanks" with a short, code-free answer', () => {
    expect(isChatter({ prompt: 'Thanks!!', answer: "You're welcome!" })).toBe(true);
    expect(isChatter({ prompt: 'hi 👋', answer: 'Hello! How can I help?' })).toBe(true);
    expect(isChatter({ prompt: 'ok', answer: 'x'.repeat(500) })).toBe(false);            // long answer = real work
    expect(isChatter({ prompt: 'thanks', answer: 'Done:\n```js\nx()\n```' })).toBe(false); // code = real work
    expect(isChatter({ prompt: 'yes', answer: 'Sure.' })).toBe(false);                   // "yes" often triggers work
    expect(isChatter({ prompt: 'thanks, now add login', answer: 'ok' })).toBe(false);
  });

  it('small talk is counted separately and never listed in the report appendix', () => {
    const turns = [turn(1, 'OPEN', { prompt: 'hi', answer: 'Hello!' }), turn(2, 'OPEN', { prompt: 'add auth', answer: 'done' })];
    const s = buildDashboardState(turns, { project: 'p', recording: true, classifierMode: 'auto', classifierDescription: '', account, sentToday: [] });
    expect(s.chatterCount).toBe(1);
    expect(s.turns.find(t => t.id === 's:1')!.chatter).toBe(true);
    expect(buildReportModel(turns, 'p').openTitles).toEqual(['add auth']);
  });

  it('chats are named after their first real question', () => {
    const turns = [
      turn(1, 'OPEN', { sessionId: 'A', prompt: 'hello', answer: 'Hi!' }),
      turn(2, 'OPEN', { sessionId: 'A', prompt: 'build a todo api in express', answer: '...' }),
      turn(3, 'OPEN', { sessionId: 'B', prompt: 'thanks', answer: 'np' }),
    ];
    expect(chatTitles(turns)).toEqual({ A: 'build a todo api in express', B: 'thanks' });
  });

  it("the AI's lean is kept on Needs Review, offered in bulk, and cleared by a manual decision", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-sugg-'));
    try {
      const store = new LedgerStore(root).load();
      for (const t of [turn(1, 'OPEN', { source: 'pending', confidence: null }), turn(2, 'OPEN', { source: 'pending', confidence: null }), turn(3, 'OPEN', { source: 'pending', confidence: null })]) store.upsert(t);
      applyVerdict(store, 's:1', { status: 'AGREED', confidence: 0.6, reason: 'probably fine', topic: null, source: 'local' }, 0.8);
      applyVerdict(store, 's:2', { status: 'DISAGREED', confidence: 0.5, reason: 'maybe wrong', topic: null, source: 'cloud' }, 0.8);
      applyVerdict(store, 's:3', { status: 'OPEN', confidence: 0, reason: 'no reaction', topic: null, source: 'local' }, 0.8);
      expect(store.get('s:1')).toMatchObject({ status: 'NEEDS_REVIEW', suggestion: 'AGREED' });
      expect(store.get('s:2')).toMatchObject({ status: 'NEEDS_REVIEW', suggestion: 'DISAGREED' });
      expect(store.get('s:3')!.suggestion).toBeNull();
      expect(acceptableSuggestions(store.all())).toEqual([{ id: 's:1', status: 'AGREED' }, { id: 's:2', status: 'DISAGREED' }]);
      setManualStatus(store, 's:1', 'OPEN');
      expect(store.get('s:1')!.suggestion).toBeNull();
      expect(acceptableSuggestions(store.all())).toHaveLength(1);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('dashboard: re-asked code answers + "file changed since"', () => {
  const code = (n: number, prompt: string, files: string[], status: TurnStatus, extra: Partial<Turn> = {}) =>
    turn(n, status, { prompt, kind: 'codeunderstand', files, ...extra });
  const opts = (fileModified?: (f: string) => number | null) => ({
    project: 'p', recording: true, classifierMode: 'auto', classifierDescription: '', account, sentToday: [], fileModified,
  });

  it('older copies point at the newest answer and leave "To decide" / Accept-all', () => {
    const turns = [
      code(1, '/codeunderstand src/app.js', ['src/app.js'], 'NEEDS_REVIEW', { suggestion: 'AGREED' }),
      code(2, '/codeunderstand src/app.js', ['src/app.js'], 'NEEDS_REVIEW', { suggestion: 'AGREED' }),
      code(3, '/codeunderstand src/db.js', ['src/db.js'], 'OPEN'),
    ];
    const s = buildDashboardState(turns, opts());
    const d = (id: string) => s.turns.find(t => t.id === id)!;
    expect(d('s:1').newerId).toBe('s:2');
    expect(d('s:2').newerId).toBeNull();
    expect(d('s:3').newerId).toBeNull();
    expect(s.suggestionCount).toBe(1);
    expect(acceptableSuggestions(turns)).toEqual([{ id: 's:2', status: 'AGREED' }]);
  });

  it('flags the newest code answer when its file changed afterwards (file times read once per file)', () => {
    const turns = [
      code(1, '/codeunderstand a.js', ['a.js'], 'OPEN'),
      code(2, '/codereview a.js', ['a.js'], 'OPEN', { kind: 'codereview' }),
      code(3, '/codeunderstand gone.js', ['gone.js'], 'OPEN'),
      turn(4, 'AGREED', { prompt: 'use postgres', answer: 'ok' }),
    ];
    let reads = 0;
    const later = Date.parse(turns[1].timestamp) + 3_600_000;
    const s = buildDashboardState(turns, opts(f => { reads++; return f === 'a.js' ? later : null; }));
    const d = (id: string) => s.turns.find(t => t.id === id)!;
    expect(d('s:1').changedFiles).toEqual(['a.js']);
    expect(d('s:2').changedFiles).toEqual(['a.js']);
    expect(d('s:3').deletedFiles).toEqual(['gone.js']);
    expect(d('s:4').changedFiles).toEqual([]); // normal answers are never checked
    expect(reads).toBe(2);
    expect(buildDashboardState(turns, opts()).turns.every(t => !t.changedFiles.length)).toBe(true);
  });
});
