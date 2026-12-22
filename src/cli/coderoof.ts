// CodeRoof command-line tool — same core code as the extension, no editor needed.
// Installed into every connected project as .coderoof/bin/coderoof.js:
//   node .coderoof/bin/coderoof.js summary|status|pdf|docx|md [projectRoot]
//   node .coderoof/bin/coderoof.js codecheck [files…]        (Phase 12, 0 AI)
//   node .coderoof/bin/coderoof.js codereport [pdf|docx|md]  (Phase 12, 0 AI)
//   node .coderoof/bin/coderoof.js codebase understand|review|test|security [audit]|map|report pdf|docx|md  (Phase 13, Pro)
// When run from .coderoof/bin/ it finds the project by itself. Used by chat slash commands in Phase 8.

import * as fs from 'fs';
import * as path from 'path';
import { renderCodecheck, runCodecheck } from '../core/codecheck';
import { renderCodeReportFacts } from '../core/codecheck/codeReport';
import { isConnected, readConfig } from '../core/config';
import { countByStatus, preview } from '../core/ledgerOps';
import { exportReport, ReportFormat } from '../core/reports/export';
import { LedgerStore } from '../core/store';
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

const CODE_CMDS = new Set(['codecheck', 'codereport', 'codebase']);

async function main() {
  const [cmd = 'summary', ...rest] = process.argv.slice(2);
  // Code commands take file names / a format, not a project folder.
  const root = findRoot(CODE_CMDS.has(cmd) ? undefined : rest[0]);
  if (!isConnected(root)) {
    console.log(`CodeRoof is not connected in ${root}. Run "CodeRoof: Connect Project" in the editor.`);
    process.exit(1);
  }
  const turns = new LedgerStore(root).load().all();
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
    '       node .coderoof/bin/coderoof.js codecheck [files…] | codereport [pdf|docx|md]\n' +
    '       node .coderoof/bin/coderoof.js codebase understand|review|test|security [audit]|map|report pdf|docx|md');
  process.exit(2);
}

main().catch(err => {
  console.error(`CodeRoof error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
