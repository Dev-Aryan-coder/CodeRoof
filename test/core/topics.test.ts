import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyVerdict } from '../../src/core/classifier/chain';
import { buildDashboardState, buildRecap } from '../../src/core/dashboard';
import { DECISIONS_REL, gist, MAX_DECISIONS, renderDecisions, syncDecisions } from '../../src/core/decisions';
import { setManualStatus } from '../../src/core/ledgerOps';
import { buildReportModel } from '../../src/core/reports/model';
import { LedgerStore } from '../../src/core/store';
import { acceptSupersede, guessTopic, isChoiceTopic, keepBoth, normalizeTopic, refreshDerived, setTopic } from '../../src/core/topics';
import { Turn, TurnStatus } from '../../src/core/types';

let n = 0;
function turn(prompt: string, answer: string, status: TurnStatus = 'AGREED', extra: Partial<Turn> = {}): Turn {
  n++;
  const ts = new Date(Date.UTC(2026, 11, 21, 9, n)).toISOString();
  return {
    id: `s:${n}`, sessionId: 's', stepIndex: n, answerStepIndex: n + 1, timestamp: ts, prompt, answer,
    model: 'm', inputTokens: 1, outputTokens: 1, toolCalls: 0, status, source: 'manual', confidence: 1, reason: null,
    topic: null, supersededById: null, supersedeSuggestion: null, note: null, capturedAt: ts, updatedAt: ts, ...extra,
  };
}

describe('topics (0 AI)', () => {
  it('guesses known subjects from the message — the one mentioned first', () => {
    expect(guessTopic('which database should I use for a todo app?')).toBe('database');
    expect(guessTopic('use Postgres instead of MySQL')).toBe('database');
    expect(guessTopic('add JWT login to the express api')).toBe('authentication');
    expect(guessTopic('switch the styling to tailwind')).toBe('styling');
    expect(guessTopic('add logging to the database layer')).toBe('database'); // decision subject wins
    expect(guessTopic('what is the meaning of life?')).toBeNull();
    expect(guessTopic('reverse a string in java')).toBeNull(); // unknown → no topic (the AI may give one)
  });

  it('normalises AI / user labels onto the same subjects', () => {
    expect(normalizeTopic('Postgres vs MySQL')).toBe('database');
    expect(normalizeTopic('db')).toBe('database');
    expect(normalizeTopic('String Reverse!')).toBe('string-reverse');
    expect(normalizeTopic('  ')).toBeNull();
    expect(isChoiceTopic('database')).toBe(true);
    expect(isChoiceTopic('api-design')).toBe(false); // many agreed API answers don't replace each other
    expect(isChoiceTopic('string-reverse')).toBe(true); // AI/user labels are specific
  });
});

describe('supersede suggestions — never automatic', () => {
  let root: string;
  let store: LedgerStore;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-topics-'));
    store = new LedgerStore(root).load();
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const add = (...ts: Turn[]) => { for (const t of ts) store.upsert(t); refreshDerived(store.all()); return ts; };

  it('changing your mind on a topic → suggestion on the newer answer; nothing is superseded by itself', () => {
    const [a, b] = add(
      turn('which database should I use?', 'Use **MySQL** — it is simple to host.'),
      turn('actually use postgres instead', 'Sure! Switching to PostgreSQL with Prisma.'),
    );
    expect(store.get(b.id)!.supersedeSuggestion).toBe(a.id);
    expect(store.get(a.id)!.status).toBe('AGREED');
    expect(store.get(a.id)!.supersedeSuggestion).toBeNull();
  });

  it('Yes → older answer SUPERSEDED, linked, out of the report and decisions; undo by hand clears the link', () => {
    const [a, b] = add(turn('which database?', 'Use MySQL.'), turn('use postgres', 'Use PostgreSQL.'));
    acceptSupersede(store, b.id);
    refreshDerived(store.all());
    expect(store.get(a.id)).toMatchObject({ status: 'SUPERSEDED', supersededById: b.id, source: 'manual' });
    expect(store.get(b.id)!.supersedeSuggestion).toBeNull();
    const report = buildReportModel(store.all(), 'p');
    expect(report.sections.flatMap(s => s.items.map(i => i.prompt))).toEqual(['use postgres']);
    expect(renderDecisions(store.all(), 'p')).not.toContain('MySQL');

    setManualStatus(store, a.id, 'AGREED');
    expect(store.get(a.id)!.supersededById).toBeNull();
  });

  it('No, keep both → never asked again for that pair; a third answer is compared with the newest', () => {
    const [a, b] = add(turn('which database?', 'MySQL for users.'), turn('database for logs?', 'MongoDB for logs.'));
    keepBoth(store, b.id);
    refreshDerived(store.all());
    expect(store.get(b.id)!.supersedeSuggestion).toBeNull();
    expect(store.get(b.id)!.keptWith).toEqual([a.id]);
    const [c] = add(turn('move logs db to postgres', 'Use PostgreSQL for logs.'));
    expect(store.get(c.id)!.supersedeSuggestion).toBe(b.id);
  });

  it('only agreed answers on choice topics; code commands, small talk and grouping topics never suggest', () => {
    add(
      turn('which database?', 'MySQL.'),
      turn('use postgres', 'Postgres.', 'OPEN'),                       // not agreed
      turn('/codereview src/db.ts', '**Files:** src/db.ts', 'AGREED', { kind: 'codereview' }),
      turn('add a GET /todos endpoint', 'Added.'),
      turn('add a POST /todos endpoint', 'Added.'),                    // api-design: groups only
    );
    expect(store.all().filter(t => t.supersedeSuggestion)).toHaveLength(0);
    expect(store.all().find(t => t.prompt.startsWith('add a POST'))!.topic).toBe('api-design');
  });

  it('a topic set by the user wins over the AI and is never guessed again', () => {
    const [a] = add(turn('reverse a string in java', 'Use StringBuilder.', 'OPEN', { source: 'pending', confidence: null }));
    setTopic(store, a.id, 'Java Strings');
    applyVerdict(store, a.id, { status: 'AGREED', confidence: 0.95, reason: 'thanks', topic: 'string-reverse', source: 'local' }, 0.8);
    expect(store.get(a.id)!.topic).toBe('java-strings');
    setTopic(store, a.id, '');
    refreshDerived(store.all());
    expect(store.get(a.id)!.topic).toBeNull();
  });

  it('dashboard + recap show the question', () => {
    const [a, b] = add(turn('which database?', 'MySQL.'), turn('use postgres', 'Postgres.'));
    const s = buildDashboardState(store.all(), {
      project: 'p', recording: true, classifierMode: 'rules', classifierDescription: '', sentToday: [], decisionsFile: '.agents/rules/coderoof-decisions.md',
      account: { signedIn: false, email: null, plan: null, used: null, limit: null, state: 'signed-out' } as never,
    });
    expect(s.replaceCount).toBe(1);
    expect(s.turns.find(t => t.id === b.id)!.replaces).toMatchObject({ id: a.id, prompt: 'which database?' });
    expect(buildRecap(store.all(), {})!.text).toContain('1 may replace an older decision');
  });
});

describe('decisions file for the AI', () => {
  let root: string;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-dec-')); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = () => path.join(root, DECISIONS_REL);

  it('gist skips filler and code', () => {
    expect(gist("Sure! Here's the plan.\n\nUse **PostgreSQL** with Prisma. It handles JSON well.")).toBe('Use PostgreSQL with Prisma.');
    expect(gist('```js\nx()\n```\nCall `x()` once at start.')).toBe('Call x() once at start.');
    expect(gist("Here's a small Express API:\n\n```js\napp()\n```\n\nRun it with `node src/app.js` and open it."))
      .toBe("Here's a small Express API."); // file names with dots don't split sentences
    expect(gist('Use Node 20.5 or newer. Then install.')).toBe('Use Node 20.5 or newer.');
  });

  it('agreed decisions only, grouped by topic, always_on rule, capped', () => {
    const turns = [
      turn('which database?', 'Use PostgreSQL.', 'AGREED', { topic: 'database', note: 'free tier on Render' }),
      turn('use mongo?', 'MongoDB is fine.', 'DISAGREED', { topic: 'database' }),
      turn('thanks', 'You are welcome!'),
      turn('/codeunderstand a.ts', '**Files:** a.ts', 'AGREED', { kind: 'codeunderstand' }),
      turn('how should errors look', 'Return JSON errors with a code field.', 'AGREED'),
    ];
    const md = renderDecisions(turns, 'demo')!;
    expect(md).toMatch(/^---\ntrigger: always_on\n/);
    expect(md).toContain('## Database\n- Use PostgreSQL.');
    expect(md).toContain("User's note: free tier on Render");
    expect(md).toContain('## General\n- Return JSON errors with a code field.');
    expect(md).not.toMatch(/MongoDB|welcome|Files:/);
    const many = Array.from({ length: MAX_DECISIONS + 10 }, (_, i) => turn(`q${i}`, `Answer ${i}.`));
    expect(renderDecisions(many, 'p')!.split('\n').filter(l => l.startsWith('- Answer'))).toHaveLength(MAX_DECISIONS);
  });

  it('writes only on change, removes its own file when nothing is agreed, never touches a user file', () => {
    expect(syncDecisions(root, [turn('q', 'Open answer.', 'OPEN')])).toBe('unchanged');
    expect(fs.existsSync(file())).toBe(false);
    const agreed = [turn('which database?', 'Use PostgreSQL.', 'AGREED', { topic: 'database' })];
    expect(syncDecisions(root, agreed)).toBe('written');
    expect(syncDecisions(root, agreed)).toBe('unchanged');
    expect(syncDecisions(root, [])).toBe('removed');
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), 'my own rules');
    expect(syncDecisions(root, agreed)).toBe('skipped');
    expect(fs.readFileSync(file(), 'utf8')).toBe('my own rules');
  });
});
