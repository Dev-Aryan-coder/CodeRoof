// Phase 10 — hardening: damaged ledger, two windows, huge / badly encoded answers, paths with spaces,
// speed with 5,000 answers, no network with default settings, Reset Project Data.
import { verifyAnswer } from '../../src/core/verify';
import { execSync, spawn } from 'child_process';
import * as esbuild from 'esbuild';
import { unzipSync, strFromU8 } from 'fflate';
import * as fs from 'fs';
import { createRequire } from 'module';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runChain } from '../../src/core/classifier/chain';
import { renderCodeReportFacts } from '../../src/core/codecheck/codeReport';
import { runCodecheck } from '../../src/core/codecheck';
import { buildDashboardState } from '../../src/core/dashboard';
import { syncDecisions } from '../../src/core/decisions';
import { loadDemoData } from '../../src/core/demoData';
import { connectProject, hookCommand, installTools } from '../../src/core/install';
import { coderoofPaths } from '../../src/core/paths';
import { exportReport, renderReport } from '../../src/core/reports/export';
import { buildReportModel, renderMarkdownReport, safeText } from '../../src/core/reports/model';
import { hookLogTail, resetProjectData } from '../../src/core/reset';
import { sanitize } from '../../src/core/sanitizer';
import { findTestGaps, reviewCodebase, securityCheck } from '../../src/core/codebase/checks';
import { exportCodebaseGuide } from '../../src/core/codebase/guide';
import { scanProject } from '../../src/core/codebase/scan';
import { renderUnderstand } from '../../src/core/codebase/summaries';
import { LedgerStore, mergeLedgers } from '../../src/core/store';
import { refreshDerived } from '../../src/core/topics';
import { LedgerFile, Turn, TurnStatus } from '../../src/core/types';

const DIST = path.join(__dirname, '../../dist');
// The real (mutable) Node modules, so the network can be blocked for everything the code under test loads.
const nodeRequire = createRequire(__filename);
const http = nodeRequire('http');
const https = nodeRequire('https');
const net = nodeRequire('net');

function turn(n: number, status: TurnStatus = 'OPEN', extra: Partial<Turn> = {}): Turn {
  const ts = new Date(Date.UTC(2026, 11, 21, 10, 0, n)).toISOString();
  return {
    id: `s:${n}`, sessionId: 's', stepIndex: n, answerStepIndex: n + 1, timestamp: ts, prompt: `question ${n}`, answer: `answer ${n}`,
    model: 'm', inputTokens: 3, outputTokens: 4, toolCalls: 0, status, source: 'rules', confidence: 0.9, reason: null,
    topic: null, supersededById: null, supersedeSuggestion: null, note: null, capturedAt: ts, updatedAt: ts, ...extra,
  };
}

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof hard '));   // a space in the path on purpose
  fs.mkdirSync(path.join(root, '.coderoof'), { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const ledgerFile = () => coderoofPaths(root).ledger;
const storeWith = (...turns: Turn[]) => { const s = new LedgerStore(root).load(); turns.forEach(t => s.upsert(t)); s.save(); return s; };

describe('damaged ledger → backup + recovery', () => {
  it('keeps ledger.json.bak and restores it when ledger.json is corrupted', () => {
    const s = storeWith(turn(1), turn(2));
    s.upsert(turn(3)); s.save();                         // .bak now = the 2-answer version
    fs.writeFileSync(ledgerFile(), '{"version":1,"turns":[{"id":"s:1"'); // cut off mid-write
    const again = new LedgerStore(root).load();
    expect(again.loadOutcome).toBe('recovered-backup');
    expect(again.all().map(t => t.id)).toEqual(['s:1', 's:2']);
    expect(again.corruptCopy && fs.existsSync(again.corruptCopy)).toBe(true);
    // The good copy is written back, and the broken file never overwrites the backup.
    expect(new LedgerStore(root).load().loadOutcome).toBe('ok');
    expect(JSON.parse(fs.readFileSync(`${ledgerFile()}.bak`, 'utf8')).turns.length).toBeGreaterThanOrEqual(2);
  });

  it('no usable backup → starts empty, keeps the damaged file', () => {
    fs.writeFileSync(ledgerFile(), 'not json at all');
    const s = new LedgerStore(root).load();
    expect(s.loadOutcome).toBe('reset-corrupt');
    expect(s.all()).toHaveLength(0);
    expect(fs.readdirSync(path.join(root, '.coderoof')).some(f => f.startsWith('ledger.json.corrupt-'))).toBe(true);
  });

  it('valid JSON that is not a ledger counts as damaged; a UTF-8 BOM is fine', () => {
    fs.writeFileSync(ledgerFile(), '[1,2,3]');
    expect(new LedgerStore(root).load().loadOutcome).toBe('reset-corrupt');
    fs.writeFileSync(ledgerFile(), '\uFEFF' + JSON.stringify({ version: 1, turns: [turn(1)] }));
    const s = new LedgerStore(root).load();
    expect(s.loadOutcome).toBe('ok');
    expect(s.all()).toHaveLength(1);
  });

  it('ledger missing but backup present (crash between writes) → recovered', () => {
    storeWith(turn(1)).save();
    fs.renameSync(ledgerFile(), `${ledgerFile()}.bak`);
    const s = new LedgerStore(root).load();
    expect(s.loadOutcome).toBe('recovered-backup');
    expect(s.all()).toHaveLength(1);
  });

  it('leaves no temp or lock files behind', () => {
    storeWith(turn(1), turn(2));
    expect(fs.readdirSync(path.join(root, '.coderoof')).filter(f => /\.tmp$|\.lock$/.test(f))).toEqual([]);
  });
});

describe('two windows on the same project', () => {
  it('both windows\' changes survive (no "last save wins")', () => {
    storeWith(turn(1), turn(2), turn(3), turn(4));
    const a = new LedgerStore(root).load();
    const b = new LedgerStore(root).load();
    a.get('s:1')!.status = 'AGREED'; a.save();               // window A decides
    b.get('s:2')!.note = 'from B'; b.upsert(turn(5)); b.delete('s:4'); b.save(); // window B, without reloading
    const disk = new LedgerStore(root).load();
    expect(disk.get('s:1')!.status).toBe('AGREED');
    expect(disk.get('s:2')!.note).toBe('from B');
    expect(disk.get('s:5')).toBeDefined();
    expect(disk.get('s:4')).toBeUndefined();
    // Window A picks up B's changes on its next poll.
    expect(a.reloadIfChanged()).toBe(true);
    expect(a.get('s:5')).toBeDefined();
    expect(a.reloadIfChanged()).toBe(false);
  });

  it('three-way merge rules: changed here wins, unchanged takes theirs, deletes stick, cursors take the max', () => {
    const base: LedgerFile = { version: 1, inboxOffset: 10, cursors: { s: 3 }, transcripts: {}, deleted: [], pauses: [], turns: [turn(1), turn(2), turn(3)] };
    const ours: LedgerFile = { ...structuredClone(base), inboxOffset: 20, cursors: { s: 5 }, turns: [{ ...turn(1), status: 'AGREED' }, turn(2), turn(3)] };
    const theirs: LedgerFile = { ...structuredClone(base), inboxOffset: 15, cursors: { s: 4, t: 1 }, deleted: ['s:3'], turns: [turn(1), { ...turn(2), status: 'DISAGREED' }, turn(9)] };
    const m = mergeLedgers(base, ours, theirs);
    expect(m.turns.map(t => [t.id, t.status])).toEqual([['s:1', 'AGREED'], ['s:2', 'DISAGREED'], ['s:9', 'OPEN']]);
    expect(m.inboxOffset).toBe(20);
    expect(m.cursors).toEqual({ s: 5, t: 1 });
    expect(m.deleted).toEqual(['s:3']);
  });

  it('two processes saving at the same time lose nothing (file lock)', async () => {
    storeWith();
    const bundle = path.join(root, 'store-bundle.cjs');
    esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/core/store.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: bundle, logLevel: 'error' });
    const worker = path.join(root, 'worker.cjs');
    fs.writeFileSync(worker, `
      const { LedgerStore } = require(${JSON.stringify(bundle)});
      const [root, tag] = process.argv.slice(2);
      const s = new LedgerStore(root).load();
      for (let i = 0; i < 40; i++) {
        const ts = new Date().toISOString();
        s.upsert({ id: tag + ':' + i, sessionId: tag, stepIndex: i, answerStepIndex: i + 1, timestamp: ts, prompt: 'p', answer: 'a',
          model: 'm', inputTokens: 0, outputTokens: 0, toolCalls: 0, status: 'OPEN', source: 'rules', confidence: 1, reason: null,
          topic: null, supersededById: null, supersedeSuggestion: null, note: null, capturedAt: ts, updatedAt: ts });
        s.save();
      }`);
    const run = (tag: string) => new Promise<number>(res => spawn(process.execPath, [worker, root, tag], { stdio: 'inherit' }).on('exit', c => res(c ?? 1)));
    // 6 processes × 40 saves: also hits the Windows case where creating the lock while another process deletes it gives EPERM.
    const tags = ['A', 'B', 'C', 'D', 'E', 'F'];
    expect(await Promise.all(tags.map(run))).toEqual(tags.map(() => 0));
    const ids = new LedgerStore(root).load().all().map(t => t.id);
    expect(ids).toHaveLength(240);
  }, 60_000);

  it('a busy lock is not taken away: others keep saving for longer than the normal wait', async () => {
    storeWith();
    const lock = `${ledgerFile()}.lock`, script = path.join(root, 'busy.cjs');
    // Like many windows that save one after the other: the lock is there for 4 s, but it is a new one all the time.
    fs.writeFileSync(script, `const fs = require('fs'), [f] = process.argv.slice(2), end = Date.now() + 4000; let stolen = 0;
      fs.writeFileSync(f, 'busy'); process.stdout.write('ready');
      while (Date.now() < end) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40); try { const now = new Date(); fs.utimesSync(f, now, now); } catch { stolen++; break; } }
      try { fs.unlinkSync(f); } catch {} process.exit(stolen ? 3 : 0);`);
    const child = spawn(process.execPath, [script, lock], { stdio: ['ignore', 'pipe', 'inherit'] });
    const done = new Promise<number>(res => child.on('exit', c => res(c ?? 1)));
    await new Promise(res => child.stdout!.once('data', res));
    storeWith(turn(1)); // waits until the lock is free
    expect(await done).toBe(0);
    expect(new LedgerStore(root).load().all()).toHaveLength(1);
  }, 30_000);

  it('a stale lock left by a crashed window is taken over', () => {
    const lock = `${ledgerFile()}.lock`;
    fs.writeFileSync(lock, '99999');
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(lock, old, old);
    const started = Date.now();
    storeWith(turn(1));
    expect(Date.now() - started).toBeLessThan(1000);
    expect(fs.existsSync(lock)).toBe(false);
  }, 30_000); // 240 saves across 6 processes — slow on a busy laptop
});

describe('huge and badly encoded answers', () => {
  const huge = 'Intro line.\n\n```js\n' + 'const x = 1;\n'.repeat(20_000) + '```\n\n' + 'word '.repeat(20_000); // ≈ 360 KB

  it('cleaning a 360 KB answer for the classifier is fast and short', () => {
    const t0 = performance.now();
    const out = sanitize(huge, 500);
    expect(performance.now() - t0).toBeLessThan(200);
    expect(out.length).toBeLessThanOrEqual(500);
    expect(out).toContain('[code block: 20000 lines, js]');
  });

  it('the dashboard gets a capped copy; reports keep it word for word', async () => {
    const t = turn(1, 'AGREED', { answer: huge });
    const s = buildDashboardState([t], { project: 'p', recording: true, classifierMode: 'auto', classifierDescription: '', account: { signedIn: false } as never, sentToday: [] });
    expect(s.turns[0].answerTruncated).toBe(true);
    expect(s.turns[0].answer.length).toBeLessThan(huge.length);
    const md = renderMarkdownReport(buildReportModel([t], 'p'));
    expect(md).toContain('word word word');
    expect(md.length).toBeGreaterThan(huge.length);
    const t0 = performance.now();
    const pdf = await renderReport([t], 'p', 'pdf');
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(performance.now() - t0).toBeLessThan(30_000);
  }, 60_000);

  it('control characters and broken surrogates never reach a report (Word would refuse the file)', async () => {
    const bad = 'ok\u0000\u0001 tab\there\nnew\u001B[31mred \uD800 lone ✓ 😀';
    expect(safeText(bad)).toBe('ok tab\there\nnew[31mred \uFFFD lone ✓ 😀');
    const t = turn(1, 'AGREED', { prompt: `q\u0007${bad}`, answer: bad, note: `n\u0002` });
    const docx = await renderReport([t], 'proj\u0003', 'docx');
    const xml = strFromU8(unzipSync(new Uint8Array(docx))['word/document.xml']);
    // eslint-disable-next-line no-control-regex
    expect(xml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
    expect(xml).toContain('😀');
    const pdf = await renderReport([t], 'p', 'pdf');
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  });
});

describe('Windows paths with spaces', () => {
  it.skipIf(!fs.existsSync(path.join(DIST, 'hook.js')))('the hook command works from a folder with spaces and brackets', () => {
    const proj = path.join(root, 'My Project (v2)');
    fs.mkdirSync(proj);
    connectProject(proj, path.join(DIST, 'hook.js'));
    installTools(proj, DIST);
    const cmd = hookCommand(coderoofPaths(proj).hookScript);
    expect(cmd).toMatch(/^node ".*My Project \(v2\).*hook\.js"$/);
    execSync(cmd, {   // run through the shell, exactly like Antigravity runs the hooks.json command
      input: JSON.stringify({ hookEventName: 'Stop', conversationId: 'c1', transcriptPath: path.join(proj, 't.jsonl'), workspacePaths: [proj] }),
      timeout: 10_000,
    });
    const inbox = fs.readFileSync(coderoofPaths(proj).inbox, 'utf8').trim().split('\n');
    expect(inbox).toHaveLength(1);
    expect(JSON.parse(inbox[0]).conversationId).toBe('c1');
    expect(hookLogTail(proj)).toEqual([]);
  });
});

describe('speed: 5,000 answers', () => {
  it('loads in < 300 ms; save, dashboard and report model stay fast', () => {
    const topics = ['database', 'authentication', 'styling', 'testing', null];
    const turns = Array.from({ length: 5000 }, (_, i) => turn(i, (['AGREED', 'DISAGREED', 'OPEN', 'NEEDS_REVIEW'] as const)[i % 4], {
      sessionId: `s${i % 40}`, prompt: `Question number ${i} about the ${topics[i % 5] ?? 'project'}`,
      answer: `Answer ${i}. `.padEnd(2000, 'lorem ipsum dolor sit amet '), topic: topics[i % 5],
      ...(i % 10 === 0 ? { kind: 'codeunderstand' as const, files: [`src/f${i % 50}.js`] } : {}),
    }));
    const s = new LedgerStore(root).load();
    turns.forEach(t => s.upsert(t));
    const tSave = performance.now(); s.save(); const save = performance.now() - tSave;
    const tLoad = performance.now(); const loaded = new LedgerStore(root).load(); const load = performance.now() - tLoad;
    const tDer = performance.now(); refreshDerived(loaded.all()); const derived = performance.now() - tDer;
    const tDash = performance.now();
    buildDashboardState(loaded.all(), { project: 'p', recording: true, classifierMode: 'auto', classifierDescription: '', account: { signedIn: false } as never, sentToday: [] });
    const dash = performance.now() - tDash;
    const tRep = performance.now(); buildReportModel(loaded.all(), 'p'); const report = performance.now() - tRep;
    const mb = fs.statSync(ledgerFile()).size / 1e6;
    console.log(`5,000 answers (${mb.toFixed(1)} MB): load ${load.toFixed(0)} ms · save ${save.toFixed(0)} ms · topics ${derived.toFixed(0)} ms · dashboard ${dash.toFixed(0)} ms · report model ${report.toFixed(0)} ms`);
    expect(loaded.all()).toHaveLength(5000);
    expect(load).toBeLessThan(300);
    expect(save).toBeLessThan(1500);
    expect(derived).toBeLessThan(500);
    expect(dash).toBeLessThan(1000);
    expect(report).toBeLessThan(1000);
  }, 60_000);
});

describe('privacy: default settings make no network calls', () => {
  it('capture, labelling by rules, reports, code check and decisions never open a connection', async () => {
    const calls: string[] = [];
    const saved = { fetch: globalThis.fetch, hr: http.request, hg: http.get, sr: https.request, sg: https.get, nc: net.connect, ncc: net.createConnection };
    const deny = (name: string) => (...args: unknown[]) => { calls.push(`${name} ${String(args[0]).slice(0, 80)}`); throw new Error('network blocked in test'); };
    globalThis.fetch = deny('fetch') as never;
    Object.assign(http, { request: deny('http.request'), get: deny('http.get') });
    Object.assign(https, { request: deny('https.request'), get: deny('https.get') });
    Object.assign(net, { connect: deny('net.connect'), createConnection: deny('net.createConnection') });
    try {
      const s = new LedgerStore(root).load();
      loadDemoData(s);
      refreshDerived(s.all());
      s.save();
      await runChain('Use Postgres.', 'thanks, that works', { mode: 'rules', threshold: 0.8 });
      for (const fmt of ['pdf', 'docx', 'md'] as const) {
        await exportReport(s.all(), root, fmt, 'out');
        await exportReport(s.all(), root, fmt, 'out', 'code');
      }
      fs.writeFileSync(path.join(root, 'a.js'), 'const a = 1;\n');
      runCodecheck(root);
      renderCodeReportFacts(root, s.all());
      syncDecisions(root, s.all());
      // Phase 13 (Pro) codebase commands — local scan, checks and the Codebase Guide (npm audit is opt-in).
      const idx = await scanProject(root);
      securityCheck(root, idx);
      findTestGaps(root, idx);
      reviewCodebase(root, idx);
      renderUnderstand(root, idx, s.all());
      await exportCodebaseGuide(root, s.all(), 'pdf');
      // The Verifier without AI. An AI key in the environment alone must not change that.
      const run = await verifyAnswer(root, { ...s.all()[0], answer: 'Installed `helmet`. Created `a.js`.' }, { turns: s.all() });
      expect(run.results.map(r => r.verdict)).toEqual(expect.arrayContaining(['supported']));
    } finally {
      globalThis.fetch = saved.fetch;
      Object.assign(http, { request: saved.hr, get: saved.hg });
      Object.assign(https, { request: saved.sr, get: saved.sg });
      Object.assign(net, { connect: saved.nc, createConnection: saved.ncc });
    }
    expect(calls).toEqual([]);
  }, 60_000);

  it('every built-in address is on this PC (localhost) — nothing points to an outside server by default', () => {
    const src = path.join(__dirname, '../../src');
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'));
    const files: string[] = [];
    const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.ts') && files.push(path.join(d, e.name)));
    walk(src);
    const outside: string[] = [];
    for (const f of files) {
      if (f.endsWith('demoData.ts')) continue; // demo chat text only, never fetched
      for (const m of fs.readFileSync(f, 'utf8').matchAll(/https?:\/\/[^\s'"`)]+/g)) {
        if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(m[0])) outside.push(`${path.basename(f)}: ${m[0]}`);
      }
    }
    // antigravity.google is only the name in the log: we start the user's own program and open no connection (see ownAi.test.ts).
    // feedback.ts: opened in the browser only after the person chose it in "Send feedback"; CodeRoof itself sends nothing.
    // The others: the Verifier's AI services. They need the user's own key AND a yes for this project (see verifyAgent.test.ts).
    expect(outside.filter(o => !['ai.ts: https://api.groq.com/openai/v1', 'ai.ts: https://openrouter.ai/api/v1', 'ownAi.ts: https://antigravity.google', 'feedback.ts: https://github.com/Dev-Aryan-coder/CodeRoof/issues/new'].includes(o))).toEqual([]);
    const props = pkg.contributes.configuration.properties;
    for (const [k, v] of Object.entries(props) as [string, { default?: unknown }][]) {
      if (typeof v.default === 'string' && /^https?:/.test(v.default)) expect(v.default, k).toMatch(/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/);
    }
  });
});

describe('Reset Project Data', () => {
  it('moves the data into .coderoof/reset-<date>/ (nothing deleted) and keeps config + tools', () => {
    const p = coderoofPaths(root);
    fs.writeFileSync(p.config, '{"recording":true}');
    storeWith(turn(1), turn(2)).save();
    fs.writeFileSync(p.inbox, '{"x":1}\n');
    fs.writeFileSync(p.hookLog, 'line1\nline2\n');
    expect(hookLogTail(root, 1)).toEqual(['line2']);
    const res = resetProjectData(root, new Date(Date.UTC(2026, 11, 21, 9, 30)));
    expect(path.basename(res.folder!)).toBe('reset-2026-12-21_09-30-00');
    expect(res.moved).toEqual(expect.arrayContaining(['ledger.json', 'ledger.json.bak', 'inbox.jsonl', 'hook.log']));
    expect(fs.existsSync(p.ledger)).toBe(false);
    expect(fs.existsSync(p.config)).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(res.folder!, 'ledger.json'), 'utf8')).turns).toHaveLength(2);
    const fresh = new LedgerStore(root).load();
    expect(fresh.loadOutcome).toBe('new');
    expect(fresh.all()).toHaveLength(0);
    expect(resetProjectData(root)).toEqual({ folder: null, moved: [] });
  });
});
