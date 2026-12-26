// Phase 13 (CodeRoof Pro, preview) — whole-codebase commands in the editor:
//   CodeRoof: Scan Codebase (Pro)          → local scan with a cancellable "x / N files" progress, then the map
//   CodeRoof: Export Codebase Guide (Pro)  → PDF / Word / Markdown, 0 AI tokens
//   CodeRoof: Explain Files with CodeRoof AI (Pro) → file explanations by the CodeRoof server (codebase credits)
// The other AI parts (review, security look) run in chat via /codebase-* with the IDE's own AI.

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { CLOUD_EXPLAIN, cloudExplainTurn, cloudFilePayload } from '../core/codebase/cloudExplain';
import { exportCodebaseGuide } from '../core/codebase/guide';
import { buildMap, writeMap } from '../core/codebase/map';
import { scanProject } from '../core/codebase/scan';
import { absorbSummaries, pendingFiles } from '../core/codebase/summaries';
import { appendLog } from '../core/housekeeping';
import { coderoofPaths } from '../core/paths';
import { ReportFormat } from '../core/reports/export';
import { AccountService } from './accountService';
import { LedgerService } from './ledgerService';

export function registerCodebaseCommands(context: vscode.ExtensionContext, ledger: () => LedgerService | undefined, log: (m: string) => void, account: AccountService) {
  const need = () => {
    const l = ledger();
    if (!l) void vscode.window.showWarningMessage('CodeRoof: connect a project first.');
    return l;
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('coderoof.scanCodebase', async () => {
      const l = need();
      if (!l) return;
      let stopped = false;
      const index = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'CodeRoof Pro: scanning the codebase (0 AI)', cancellable: true },
        async (progress, token) => {
          let last = 0;
          return scanProject(l.root, {
            onProgress: (done, total) => {
              const pct = total ? (done / total) * 100 : 100;
              progress.report({ message: `${done} / ${total} files`, increment: pct - last });
              last = pct;
            },
            shouldStop: () => (stopped = token.isCancellationRequested),
          });
        },
      );
      const map = buildMap(l.root, index);
      const file = writeMap(l.root, index, map);
      const pending = pendingFiles(index, absorbSummaries(l.root, l.turns(), index), l.turns(), map);
      log(`Codebase scan: ${index.files.length} files (${index.changed.length} new/changed), ${pending.length} need a summary${stopped ? ' — stopped early, run again to continue' : ''}.`);
      await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: true });
      const msg = stopped
        ? `CodeRoof Pro: scan stopped at ${index.files.length} files — run it again to continue (finished files are cached).`
        : `CodeRoof Pro: ${index.files.length} files scanned (${index.changed.length} new or changed). ${pending.length ? `${pending.length} file(s) need a summary — type /codebase-understand in the chat (uses your IDE's AI, in batches of 8).` : 'Every file has an up-to-date summary.'}`;
      const pick = await vscode.window.showInformationMessage(msg, ...(pending.length ? ['Explain with CodeRoof AI'] : []), 'Copy /codebase-understand', 'Export Codebase Guide');
      if (pick === 'Explain with CodeRoof AI') await vscode.commands.executeCommand('coderoof.explainCodebaseCloud');
      if (pick === 'Copy /codebase-understand') await vscode.env.clipboard.writeText('/codebase-understand');
      if (pick === 'Export Codebase Guide') await vscode.commands.executeCommand('coderoof.exportCodebaseGuide');
    }),

    vscode.commands.registerCommand('coderoof.explainCodebaseCloud', async () => {
      const l = need();
      if (!l) return;
      await explainWithCloud(l, account, log);
    }),

    vscode.commands.registerCommand('coderoof.exportCodebaseGuide', async () => {
      const l = need();
      if (!l) return;
      const pick = await vscode.window.showQuickPick([
        { label: '$(file-pdf) PDF', format: 'pdf' as ReportFormat },
        { label: '$(file) Word (.docx)', format: 'docx' as ReportFormat },
        { label: '$(markdown) Markdown', format: 'md' as ReportFormat },
      ], { title: 'CodeRoof Pro: Codebase Guide — map, file summaries, findings (0 AI tokens)' });
      if (!pick) return;
      const outDir = vscode.workspace.getConfiguration('coderoof').get<string>('reports.outputDir', 'coderoof-reports');
      try {
        const r = await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: 'CodeRoof Pro: building the Codebase Guide…' },
          () => exportCodebaseGuide(l.root, l.turns(), pick.format, outDir),
        );
        log(`Codebase Guide: ${r.file} (${r.summarised}/${r.files} files summarised, ${r.high} high findings)`);
        const done = await vscode.window.showInformationMessage(
          `CodeRoof Pro: Codebase Guide saved — ${r.summarised} of ${r.files} files summarised, ${r.high} high-severity finding(s), 0 AI tokens.` +
            (r.summarised === 0 ? ' Type /codebase-understand in the chat to add file summaries.' : ''),
          'Open', 'Show in Folder');
        const uri = vscode.Uri.file(r.file);
        if (done === 'Open') {
          if (path.extname(r.file) === '.md') await vscode.window.showTextDocument(uri);
          else await vscode.env.openExternal(uri);
        }
        if (done === 'Show in Folder') await vscode.commands.executeCommand('revealFileInOS', uri);
      } catch (err) {
        log(`Codebase Guide failed: ${err instanceof Error ? err.stack : String(err)}`);
        void vscode.window.showErrorMessage(`CodeRoof: could not build the Codebase Guide — ${err instanceof Error ? err.message : String(err)}`);
      }
    }),
  );
}

/** W5: explains the files that need it with CodeRoof AI — Pro plan, 1 codebase credit per file, asked every time. */
async function explainWithCloud(l: LedgerService, account: AccountService, log: (m: string) => void): Promise<void> {
  const token = await account.token();
  if (!token || !account.info()) {
    const pick = await vscode.window.showInformationMessage('CodeRoof Pro: sign in to your CodeRoof account to explain files with CodeRoof AI.', 'Sign In');
    if (pick) await vscode.commands.executeCommand('coderoof.signIn');
    return;
  }
  const client = account.client();
  const plansUrl = `${account.websiteUrl()}/#/plans`;

  let credits;
  try {
    credits = await client.codebaseCredits(token);
  } catch (err) {
    void vscode.window.showErrorMessage(`CodeRoof: can't reach the CodeRoof server (${account.serverUrl()}). ${err instanceof Error ? err.message : ''}`);
    return;
  }
  if (!credits) { await account.handleUnauthorized(); return; }
  if (credits.limit === 0) {
    const pick = await vscode.window.showInformationMessage(
      `Explaining a whole codebase with CodeRoof AI is a CodeRoof Pro feature (you are on ${credits.planLabel}). ` +
        'Pro includes codebase credits every month — 1 credit explains 1 file. On Free you can still use /codebase-understand with your IDE\'s own AI.',
      'See Plans', 'Copy /codebase-understand');
    if (pick === 'See Plans') void vscode.env.openExternal(vscode.Uri.parse(plansUrl));
    if (pick === 'Copy /codebase-understand') await vscode.env.clipboard.writeText('/codebase-understand');
    return;
  }

  const index = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'CodeRoof Pro: scanning the codebase (0 AI)' },
    () => scanProject(l.root),
  );
  const map = buildMap(l.root, index);
  const pending = pendingFiles(index, absorbSummaries(l.root, l.turns(), index), l.turns(), map);
  if (!pending.length) {
    void vscode.window.showInformationMessage('CodeRoof Pro: every file already has an up-to-date explanation — 0 credits used. Export the Codebase Guide to read them.');
    return;
  }
  if (credits.remaining === 0) {
    const pick = await vscode.window.showWarningMessage(
      `CodeRoof Pro: no codebase credits left this month (${credits.used} of ${credits.limit} used; new credits on ${new Date(credits.resetsAt).toLocaleDateString()}).`, 'See Plans');
    if (pick) void vscode.env.openExternal(vscode.Uri.parse(plansUrl));
    return;
  }

  const n = Math.min(pending.length, credits.remaining);
  const go = await vscode.window.showInformationMessage(
    `Explain ${n} file${n === 1 ? '' : 's'} with CodeRoof AI?`,
    {
      modal: true,
      detail:
        `Uses ${n} of your ${credits.remaining} codebase credits left this month (${credits.planLabel} plan). ` +
        `${pending.length > n ? `${pending.length - n} more file(s) need one but you have no credits for them. ` : ''}` +
        'Only new, changed or disagreed files are sent — files with an up-to-date explanation never cost credits again.\n\n' +
        'What leaves your PC, per file: its path, a few facts CodeRoof measured (lines, which files use it) and its code ' +
        `(first ${CLOUD_EXPLAIN.maxCodeChars.toLocaleString()} characters) with passwords, keys, tokens and emails masked. ` +
        '.env files, keys and certificates are never read. The CodeRoof server passes the code to Groq for this one answer and does not store it. ' +
        'Every file sent is listed in .coderoof/sent-log.jsonl.',
    },
    `Explain ${n} file${n === 1 ? '' : 's'}`,
  );
  if (!go) return;

  const todo = pending.slice(0, n);
  const explained: { path: string; text: string }[] = [];
  const failed: string[] = [];
  let stopMsg: string | null = null;
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'CodeRoof AI is explaining your files', cancellable: true },
    async (progress, cancel) => {
      for (let i = 0; i < todo.length && !cancel.isCancellationRequested; i += CLOUD_EXPLAIN.filesPerCall) {
        const chunk = todo.slice(i, i + CLOUD_EXPLAIN.filesPerCall);
        progress.report({ message: `${i} / ${todo.length} files — ${chunk.map(f => path.basename(f.path)).join(', ')}`, increment: 0 });
        const payloads = chunk.map(f => cloudFilePayload(l.root, f, map)).filter((p): p is NonNullable<typeof p> => !!p);
        for (const p of payloads) logSent(l.root, p.payload.path, p.payload.content.length, p.masked);
        const r = await client.explainFiles(token, index.project, payloads.map(p => p.payload));
        if (r.kind === 'unauthorized') { stopMsg = 'signed out'; await account.handleUnauthorized(); return; }
        if (r.kind === 'plan' || r.kind === 'credits') { stopMsg = r.message; return; }
        if (r.kind === 'unavailable') { failed.push(...payloads.map(p => p.payload.path)); stopMsg = r.message; return; }
        explained.push(...r.summaries);
        failed.push(...r.failed);
        if (r.summaries.length) l.addTurn(cloudExplainTurn(r.summaries)); // saved after every call: a stop keeps what is done
        progress.report({ message: `${Math.min(i + chunk.length, todo.length)} / ${todo.length} files`, increment: (chunk.length / todo.length) * 100 });
      }
    },
  );

  const after = await client.codebaseCredits(token).catch(() => null);
  log(`CodeRoof AI explained ${explained.length} file(s)${failed.length ? `, ${failed.length} failed (${failed.join(', ')})` : ''}${stopMsg ? ` — stopped: ${stopMsg}` : ''}.`);
  const left = after ? ` ${after.remaining} of ${after.limit} credits left this month.` : '';
  const text = explained.length
    ? `CodeRoof AI explained ${explained.length} file${explained.length === 1 ? '' : 's'} (${explained.length} credit${explained.length === 1 ? '' : 's'}).${failed.length ? ` ${failed.length} could not be explained — not charged, run again later.` : ''}${stopMsg ? ` Stopped: ${stopMsg}` : ''}${left} Check each file (✓ / ✗) in the dashboard.`
    : `CodeRoof AI explained no files${stopMsg ? ` — ${stopMsg}` : ''}. No credits were used.`;
  const pick = await vscode.window.showInformationMessage(text, ...(explained.length ? ['Open Dashboard', 'Export Codebase Guide'] : []));
  if (pick === 'Open Dashboard') await vscode.commands.executeCommand('coderoof.openDashboard');
  if (pick === 'Export Codebase Guide') await vscode.commands.executeCommand('coderoof.exportCodebaseGuide');
}

/** Lists each file sent (never its content) in .coderoof/sent-log.jsonl — shown in the dashboard's "Data sent today". */
function logSent(root: string, file: string, chars: number, masked: number) {
  try {
    appendLog(coderoofPaths(root).sentLog, JSON.stringify({
      ts: new Date().toISOString(), provider: 'coderoof-ai',
      payload: { file: `Codebase file ${file} — ${chars.toLocaleString()} characters of code${masked ? `, ${masked} secret(s) masked` : ''}` },
    }));
  } catch { /* logging must never stop the run */ }
}
