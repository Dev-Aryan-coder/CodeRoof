// CodeRoof command-line tool — same core code as the extension, no editor needed.
// Installed into every connected project as .coderoof/bin/coderoof.js:
//   node .coderoof/bin/coderoof.js summary|status|pdf|docx|md [projectRoot]
//   node .coderoof/bin/coderoof.js codecheck [files…]        (Phase 12, 0 AI)
//   node .coderoof/bin/coderoof.js codereport [pdf|docx|md]  (Phase 12, 0 AI)
//   node .coderoof/bin/coderoof.js verify [answer id] [--json] [--trace]   (are the claims of the answer true?)
//   node .coderoof/bin/coderoof.js codebase understand|review|test|security [audit]|map|report pdf|docx|md  (Phase 13, Pro)
// When run from .coderoof/bin/ it finds the project by itself. Used by chat slash commands in Phase 8.

import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';
import { renderCodecheck, runCodecheck } from '../core/codecheck';
import { renderCodeReportFacts } from '../core/codecheck/codeReport';
import { isConnected, readConfig } from '../core/config';
import { countByStatus, preview, setManualStatus } from '../core/ledgerOps';
import { autoCheck, StopEvent } from '../core/autoCheck';
import { explainText } from '../core/explain';
import { answerFiles, earlierFiles } from '../core/fileChanges';
import { exportReport, ReportFormat } from '../core/reports/export';
import { LedgerStore } from '../core/store';
import { openTracer } from '../core/telemetry';
import { summarize, verifyAnswer } from '../core/verify';
import { aiFromEnv, hostOf } from '../core/verify/ai';
import { allowSend, consentText, logSent, maySend } from '../core/verify/consent';
import { renderRun } from '../core/verify/render';
import { Turn } from '../core/types';
import { renderSummary, writeSummary } from '../core/summary';
import { findTestGaps, renderReview, renderSecurity, renderTestGaps, reviewCodebase, securityCheck } from '../core/codebase/checks';
import { exportCodebaseGuide } from '../core/codebase/guide';
import { writeMap } from '../core/codebase/map';
import { scanProject } from '../core/codebase/scan';
import { renderUnderstand } from '../core/codebase/summaries';

const PRO = 'CodeRoof Pro (preview)';

/** Phase 13: whole-codebase commands. Every one starts with the local scan (hash cache → only changed files re-read). */
async function codebase(root: string, turns: Parameters<typeof renderUnderstand>[2], sub: string | undefined, arg: string | undefined) {
  if (sub === 'report') {
    const fmt = arg === 'docx' || arg === 'word' ? 'docx' : arg === 'md' ? 'md' : 'pdf';
    const r = await exportCodebaseGuide(root, turns, fmt);
    console.log(`Codebase Guide saved: ${r.file} (${r.summarised} of ${r.files} files summarised, ${r.agreed} agreed, ${r.high} high-severity finding(s), 0 AI tokens) — ${PRO}` +
      (r.summarised === 0 ? ' — run /codebase-understand first for the file summaries.' : ''));
    return;
  }
  const index = await scanProject(root);
  const head = (title: string) => `# CodeRoof Pro — ${title}

_${PRO} · ${index.files.length} code files scanned (${index.changed.length} new or changed since the last scan) · 0 AI tokens_
`;
  if (sub === 'understand' || sub === 'helper' || sub === undefined) { console.log(renderUnderstand(root, index, turns)); return; }
  if (sub === 'map') { console.log(`${head('codebase map')}
Saved: ${writeMap(root, index)}`); return; }
  if (sub === 'review') { console.log(`${head('codebase review')}
${renderReview(reviewCodebase(root, index))}`); return; }
  if (sub === 'test') { console.log(`${head('codebase test gaps')}
${renderTestGaps(findTestGaps(root, index))}`); return; }
  if (sub === 'security') { console.log(`${head('codebase security')}
${renderSecurity(securityCheck(root, index, { audit: arg === 'audit' }))}`); return; }
  console.log('Usage: node .coderoof/bin/coderoof.js codebase understand|review|test|security [audit]|map|report pdf|docx|md');
  process.exit(2);
}

/** Explicit argument → that folder; else the project this script lives in (…/.coderoof/bin); else the current folder. */
function findRoot(arg: string | undefined): string {
  if (arg) return path.resolve(arg);
  const own = path.resolve(__dirname, '..', '..');
  if (path.basename(path.dirname(__dirname)) === '.coderoof' && isConnected(own)) return own;
  return process.cwd();
}

/** A question in the terminal. Without a person at the keyboard the answer is always no. */
async function question(text: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return '';
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return (await new Promise<string>(r => { rl.on('close', () => r('')); rl.question(text, r); })).trim().toLowerCase(); } finally { rl.close(); }
}
const yes = async (text: string) => /^y(es)?$/.test(await question(text));

/** Checks the claims of one answer against the project. Changes no file of the project. The status changes only when the user says so. */
async function verify(root: string, store: LedgerStore, args: string[]) {
  const flags = args.filter(a => a.startsWith('--')), id = args.find(a => !a.startsWith('--'));
  const wrong = flags.find(f => !['--json', '--trace', '--no-llm'].includes(f));
  if (wrong) { console.error(`Unknown option ${wrong}. Use: verify [answer id] [--json] [--trace] [--no-llm]`); process.exitCode = 2; return; }
  const turn: Turn | undefined = id ? store.get(id) : store.latest();
  if (!turn) {
    console.error(id ? `No recorded answer with the id ${id}.` : 'No AI answer recorded yet. Ask your AI assistant something first.');
    process.exitCode = 2;
    return;
  }
  const { tracer, note } = openTracer(root, __dirname);
  let ai = flags.includes('--no-llm') ? null : aiFromEnv();
  if (ai && !maySend(root, ai)) {
    if (await yes(`\n${consentText(ai)}\nAllow this for this project? (y/n) `)) allowSend(root, ai);
    else { console.error(`Nothing is sent to ${hostOf(ai)}. Checking without AI.`); ai = null; }
  }
  const run = await verifyAnswer(root, turn, {
    tracer, ai, turns: store.all(), files: answerFiles(root, turn, store.getTranscriptPath(turn.sessionId)), earlier: earlierFiles(root, turn, store.all(), store.getTranscriptPath(turn.sessionId)), onSend: s => logSent(root, s),
    approveTests: cmd => yes(`\nThe answer says that tests pass. Run them now?\n  ${cmd}\n  in ${root}\nThis starts code of this project. (y/n) `),
  });
  await tracer.finish();
  // Keep the result with the answer. Another window may have saved in the meantime.
  store.reloadIfChanged();
  const kept = store.get(turn.id);
  if (kept) { kept.verification = summarize(run); store.save(); }
  console.log(flags.includes('--json') ? JSON.stringify(run, null, 2) : renderRun(run, turn, { trace: flags.includes('--trace') }));
  if (note) console.error(note);
  if (kept && run.results.length && !flags.includes('--json')) {
    const status = ({ a: 'AGREED', d: 'DISAGREED', o: 'OPEN' } as const)[(await question('\nYour decision: (a)gree, (d)isagree, (o)pen, Enter = later: '))[0] as 'a' | 'd' | 'o'];
    if (status) { store.reloadIfChanged(); setManualStatus(store, turn.id, status); store.save(); console.log(`Saved: ${status}.`); }
  }
}

/** Called by the hook when the user switched on "check by itself". Prints one JSON object, and nothing when all is well. */
async function autocheckFromHook(root: string): Promise<void> {
  let input = '';
  for await (const part of process.stdin) input += part;
  const reason = await autoCheck(root, JSON.parse(input) as StopEvent);
  if (reason) process.stdout.write(JSON.stringify({ decision: 'continue', reason }));
}

const CODE_CMDS = new Set(['autocheck', 'codecheck', 'codereport', 'codebase', 'verify']);

async function main() {
  const [cmd = 'summary', ...rest] = process.argv.slice(2);
  // Code commands take file names / a format, not a project folder.
  const root = findRoot(CODE_CMDS.has(cmd) ? undefined : rest[0]);
  if (!isConnected(root)) {
    console.log(`CodeRoof is not connected in ${root}. Run "CodeRoof: Connect Project" in the editor.`);
    process.exit(1);
  }
  if (cmd === 'autocheck') { await autocheckFromHook(root); process.exit(0); }
  const store = new LedgerStore(root).load(), turns = store.all();
  const recording = readConfig(root).recording;

  if (cmd === 'summary') {
    writeSummary(root, turns, recording);
    console.log(renderSummary(turns, path.basename(root), recording));
    return;
  }
  if (cmd === 'status') {
    const c = countByStatus(turns);
    const last = [...turns].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))[0];
    const pending = turns.filter(t => t.source === 'pending').length;
    const inbox = path.join(root, '.coderoof', 'inbox.jsonl');
    console.log([
      `CodeRoof status — ${path.basename(root)}`,
      `  Recording:   ${recording ? 'ON' : 'PAUSED'}`,
      `  Answers:     ${turns.length} (${c.AGREED} agreed, ${c.DISAGREED} disagreed, ${c.OPEN} open, ${c.NEEDS_REVIEW} need review)`,
      `  Waiting for auto-label: ${pending}`,
      `  Last capture: ${last ? `${new Date(last.capturedAt).toLocaleString()} — ${preview(last.prompt, 60)}` : 'none yet'}`,
      `  Inbox:       ${fs.existsSync(inbox) ? `${fs.statSync(inbox).size} bytes` : 'empty'}`,
    ].join('\n'));
    return;
  }
  if (cmd === 'verify') { await verify(root, store, rest); return; }
  if (cmd === 'codecheck' && rest.includes('--explain')) {
    console.log(explainText(root, rest.filter(a => a !== '--explain')));
    return;
  }
  if (cmd === 'codecheck') {
    console.log(renderCodecheck(runCodecheck(root, rest)));
    return;
  }
  if (cmd === 'codereport') {
    const fmt = rest[0];
    if (fmt === 'pdf' || fmt === 'docx' || fmt === 'md') {
      const res = await exportReport(turns, root, fmt, 'coderoof-reports', 'code');
      console.log(`Code Report saved: ${res.file} (${res.included} code answers, ${res.agreed} agreed, 0 AI tokens)` +
        (res.included === 0 ? ' — run /codeunderstand, /codereview or /codetest first.' : ''));
      return;
    }
    console.log(renderCodeReportFacts(root, turns));
    return;
  }
  if (cmd === 'codebase') {
    await codebase(root, turns, rest[0], rest[1]);
    return;
  }
  if (cmd === 'pdf' || cmd === 'docx' || cmd === 'md') {
    const res = await exportReport(turns, root, cmd as ReportFormat);
    console.log(`Report saved: ${res.file} (${res.agreed} agreed answers, 0 AI tokens)`);
    return;
  }
  console.log('Usage: node .coderoof/bin/coderoof.js summary|status|pdf|docx|md [projectRoot]\n' +
    '       node .coderoof/bin/coderoof.js codecheck [--explain] [files…] [part 2] | codereport [pdf|docx|md]\n' +
    '       node .coderoof/bin/coderoof.js verify [answer id] [--json] [--trace]\n' +
    '       node .coderoof/bin/coderoof.js codebase understand|review|test|security [audit]|map|report pdf|docx|md');
  process.exit(2);
}

main().catch(err => {
  console.error(`CodeRoof error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
