import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudClient } from '../../src/core/cloud/client';
import { cloudExplainTurn, cloudFilePayload } from '../../src/core/codebase/cloudExplain';
import { buildMap } from '../../src/core/codebase/map';
import { scanProject } from '../../src/core/codebase/scan';
import { absorbSummaries, parseSummaries, pendingFiles, setFileVerdict } from '../../src/core/codebase/summaries';

const DEMO = path.join(__dirname, '../../demo/todo-api');
let root = '';
afterEach(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); root = ''; });

function reply(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}
const credits = { plan: 'PRO', planLabel: 'Pro', used: 2, limit: 300, remaining: 298, resetsAt: '2027-01-01T00:00:00Z' };

describe('CodeRoof AI file explanations (Pro, W5)', () => {
  it('sends code with secrets masked, plus measured facts — never the planted password', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-ce-'));
    fs.cpSync(DEMO, root, { recursive: true });
    const index = await scanProject(root);
    const map = buildMap(root, index);
    const cfg = cloudFilePayload(root, index.files.find(f => f.path === 'src/config.js')!, map)!;
    expect(cfg.payload.content).not.toContain('Tod0Demo');
    expect(cfg.payload.content).toContain('[REDACTED]');
    expect(cfg.masked).toBeGreaterThan(0);
    expect(cfg.payload.context).toContain('Used by: src/db.js, src/server.js');
    const db = cloudFilePayload(root, index.files.find(f => f.path === 'src/db.js')!, map)!;
    expect(db.payload.content).toContain('SELECT * FROM todos WHERE id = ');
    expect(db.payload.context).toContain('Offers to other files: query, findTodo, addTodo');
  });

  it('answers become a recorded /codebase-understand answer: cached by hash, ✓/✗ per file, not asked again', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-ce-'));
    fs.cpSync(DEMO, root, { recursive: true });
    const index = await scanProject(root);
    const map = buildMap(root, index);
    const before = pendingFiles(index, absorbSummaries(root, [], index), [], map).map(f => f.path);
    expect(before).toContain('src/db.js');

    const t = cloudExplainTurn([
      { path: 'src/db.js', text: '**In one sentence:** talks to the database.\n\n**Think of it like:** a librarian.' },
      { path: 'src/app.js', text: '**In one sentence:** the small demo server.' },
    ], new Date(Date.now() + 1000));
    expect(t.kind).toBe('codebase-understand');
    expect(t.model).toBe('CodeRoof AI');
    expect(t.status).toBe('OPEN');
    expect(parseSummaries(t.answer).map(s => s.path)).toEqual(['src/db.js', 'src/app.js']);

    const after = pendingFiles(index, absorbSummaries(root, [t], index), [t], map).map(f => f.path);
    expect(after).not.toContain('src/db.js');
    expect(after.length).toBe(before.length - 2);
    expect(setFileVerdict(t, 'src/db.js', 'DISAGREED')).toBe(true);
    expect(pendingFiles(index, absorbSummaries(root, [t], index), [t], map).map(f => f.path)).toContain('src/db.js');
  });

  it('client: ok, Pro required, credits used up, signed out, server down', async () => {
    const files = [{ path: 'a.js', language: 'JavaScript', context: '', content: 'x' }];
    const ok = await new CloudClient('http://srv', reply(200, { summaries: [{ path: 'a.js', text: 'T' }, { path: 5 }], failed: ['b.js'], credits }) as unknown as typeof fetch)
      .explainFiles('tok', 'p', files);
    expect(ok).toEqual({ kind: 'ok', summaries: [{ path: 'a.js', text: 'T' }], failed: ['b.js'], credits });
    const plan = await new CloudClient('http://srv', reply(403, { error: 'PLAN_REQUIRED', message: 'Pro only', upgradeUrl: 'http://w/#/plans' }) as unknown as typeof fetch).explainFiles('tok', 'p', files);
    expect(plan).toEqual({ kind: 'plan', message: 'Pro only', upgradeUrl: 'http://w/#/plans' });
    const used = await new CloudClient('http://srv', reply(429, { error: 'CREDITS_USED', message: 'none left', credits }) as unknown as typeof fetch).explainFiles('tok', 'p', files);
    expect(used.kind).toBe('credits');
    expect((await new CloudClient('http://srv', reply(401, {}) as unknown as typeof fetch).explainFiles('tok', 'p', files)).kind).toBe('unauthorized');
    expect((await new CloudClient('http://srv', reply(503, { message: 'busy' }) as unknown as typeof fetch).explainFiles('tok', 'p', files))).toEqual({ kind: 'unavailable', message: 'busy' });
    const down = vi.fn(async () => { throw new Error('ECONNREFUSED'); });
    expect((await new CloudClient('http://srv', down as unknown as typeof fetch).explainFiles('tok', 'p', files)).kind).toBe('unavailable');
    expect(await new CloudClient('http://srv', reply(200, credits) as unknown as typeof fetch).codebaseCredits('tok')).toEqual(credits);
    expect(await new CloudClient('http://srv', reply(401, {}) as unknown as typeof fetch).codebaseCredits('tok')).toBeNull();
  });
});
