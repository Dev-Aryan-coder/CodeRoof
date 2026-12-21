import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeConfig } from '../../src/core/config';
import { ingest } from '../../src/core/ingest';
import { countByStatus, newestFirst, preview, reviewQueue, setManualStatus } from '../../src/core/ledgerOps';
import { coderoofPaths } from '../../src/core/paths';
import { LedgerStore } from '../../src/core/store';
import { DEFAULT_CONFIG } from '../../src/core/types';

const FIXTURE = path.join(__dirname, '../fixtures/antigravity/transcript_full.jsonl');
const CONV = '6b2925ec-b836-490d-90e8-ce6df0fa1a3b';
let root: string;
let store: LedgerStore;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-ops-'));
  writeConfig(root, DEFAULT_CONFIG);
  const t = path.join(root, 'brain', 'transcript_full.jsonl');
  fs.mkdirSync(path.dirname(t), { recursive: true });
  fs.copyFileSync(FIXTURE, t);
  fs.appendFileSync(coderoofPaths(root).inbox,
    JSON.stringify({ v: 1, event: 'Stop', conversationId: CONV, transcriptPath: t, fullyIdle: true, ts: '' }) + '\n');
  store = new LedgerStore(root).load();
  ingest(root, store);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('ledger operations', () => {
  it('counts by status', () => {
    expect(countByStatus(store.all())).toMatchObject({ OPEN: 6, AGREED: 0, total: 6 });
  });

  it('manual status wins and survives a re-ingest', () => {
    const id = `${CONV}:2`;
    setManualStatus(store, id, 'AGREED', '  makes sense  ');
    store.save();
    ingest(root, store, { catchUp: true });
    const t = new LedgerStore(root).load().get(id)!;
    expect(t.status).toBe('AGREED');
    expect(t.source).toBe('manual');
    expect(t.note).toBe('makes sense');
  });

  it('keeps the note when none is given, clears it with empty string', () => {
    const id = `${CONV}:4`;
    setManualStatus(store, id, 'DISAGREED', 'wrong api');
    setManualStatus(store, id, 'OPEN');
    expect(store.get(id)!.note).toBe('wrong api');
    setManualStatus(store, id, 'OPEN', '');
    expect(store.get(id)!.note).toBeNull();
  });

  it('throws on an unknown id', () => {
    expect(() => setManualStatus(store, 'nope', 'AGREED')).toThrow(/not found/);
  });

  it('latest() is the newest turn', () => {
    expect(store.latest()!.stepIndex).toBe(12);
    expect(newestFirst(store.all())[0].stepIndex).toBe(12);
  });

  it('review queue puts NEEDS_REVIEW first and excludes decided turns', () => {
    setManualStatus(store, `${CONV}:0`, 'NEEDS_REVIEW');
    setManualStatus(store, `${CONV}:2`, 'AGREED');
    const q = reviewQueue(store.all());
    expect(q[0].stepIndex).toBe(0);
    expect(q.map(t => t.stepIndex)).not.toContain(2);
    expect(q).toHaveLength(5);
  });

  it('deleted turns are never re-imported, even the latest one', () => {
    const id = `${CONV}:12`;
    expect(store.delete(id)).toBe(true);
    store.save();
    ingest(root, store, { catchUp: true });
    expect(new LedgerStore(root).load().get(id)).toBeUndefined();
  });

  it('preview collapses code and whitespace', () => {
    expect(preview('Here:\n```java\nint x;\n```\n  done', 80)).toBe('Here: [code] done');
    expect(preview('a'.repeat(100), 10)).toHaveLength(10);
  });
});
