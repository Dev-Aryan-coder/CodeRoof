import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { acceptableSuggestions } from '../../src/core/dashboard';
import { renderDecisions } from '../../src/core/decisions';
import { demoTurns, isDemo, loadDemoData, removeDemoData } from '../../src/core/demoData';
import { countByStatus, isChatter } from '../../src/core/ledgerOps';
import { buildReportModel } from '../../src/core/reports/model';
import { LedgerStore } from '../../src/core/store';
import { Turn } from '../../src/core/types';

describe('demo data (judges fallback)', () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-demo-'));
    fs.mkdirSync(path.join(root, '.coderoof')); // created by Connect in real use
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const real: Turn = {
    ...demoTurns()[1], id: 'real:1', sessionId: 'real', prompt: 'my real question', answer: 'my real answer', status: 'AGREED',
  };

  it('covers every feature the demo script shows', () => {
    const store = new LedgerStore(root).load();
    loadDemoData(store);
    const turns = store.all();
    const c = countByStatus(turns);
    expect(c.AGREED).toBeGreaterThanOrEqual(4);
    expect(c.DISAGREED).toBeGreaterThanOrEqual(1);
    expect(c.OPEN).toBeGreaterThanOrEqual(2);
    expect(c.NEEDS_REVIEW).toBe(3);
    expect(acceptableSuggestions(turns)).toHaveLength(3);
    expect(turns.filter(isChatter)).toHaveLength(2);
    expect(turns.filter(t => t.kind)).toHaveLength(2);
    // The MySQL → Postgres change of mind becomes a replace question.
    const pg = turns.find(t => t.prompt.includes('postgres'))!;
    expect(pg.topic).toBe('database');
    expect(store.get(pg.supersedeSuggestion!)!.prompt).toContain('which database');
    // Reports + decisions have content right away.
    expect(buildReportModel(turns, 'demo').agreedCount).toBeGreaterThan(0);
    expect(buildReportModel(turns, 'demo', new Date(), 'code').agreedCount).toBe(1);
    expect(renderDecisions(turns, 'demo')).toContain('PostgreSQL');
  });

  it('load twice = one fresh set; remove takes only demo answers; works after a demo answer was deleted', () => {
    const store = new LedgerStore(root).load();
    store.upsert(real);
    const n = loadDemoData(store);
    loadDemoData(store);
    expect(store.all().filter(isDemo)).toHaveLength(n);
    store.delete('demo:2');
    store.save();
    const again = new LedgerStore(root).load();
    loadDemoData(again);
    expect(again.get('demo:2')).toBeDefined();
    expect(removeDemoData(again)).toBe(n);
    expect(again.all().map(t => t.id)).toEqual(['real:1']);
  });

  it('timestamps are relative to now (fresh on demo day)', () => {
    const now = new Date('2027-03-01T12:00:00Z');
    const ts = demoTurns(now).map(t => Date.parse(t.timestamp));
    expect(Math.max(...ts)).toBeLessThan(now.getTime());
    expect(now.getTime() - Math.min(...ts)).toBeLessThan(2 * 86_400_000);
  });
});
