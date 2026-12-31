import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { execFile } from 'child_process';
import { deleteResets, deleteStoredCode, markActive, mb, oldAnswers, removeFromProject, storage } from '../core/housekeeping';
import { hookLogTail, resetProjectData } from '../core/reset';
import { isConnected } from '../core/config';
import { addGitignoreEntry, connectProject, gitignoreNeedsEntry, installTools, updateHooks } from '../core/install';
import { registerRepairCommands } from './repairCommands';
import { Autopilot } from './autopilotService';
import { AccountService } from './accountService';
import { ClassifierService } from './classifierService';
import { DashboardPanel } from './dashboardPanel';
import { DecisionSync } from './decisionSync';
import { EvidenceWatcher } from './evidenceWatcher';
import { registerDemoCommands } from './demoCommands';
import { registerFeedbackCommand } from './feedbackCommand';
import { MenuViewProvider } from './menuView';
import { RecapScheduler } from './recapScheduler';
import { registerClassifierCommands } from './classifierCommands';
import { registerCommands } from './commands';
import { OwnAiCheck } from './ownAiCheck';
import { registerVerifyCommands } from './verifyCommands';
import { registerReportCommands } from './reportCommands';
import { registerCodebaseCommands } from './codebaseCommands';
import { InboxWatcher } from './inboxWatcher';
import { LedgerService } from './ledgerService';
import { TURN_SCHEME, TurnViewer } from './turnViewer';
import { LedgerTreeProvider } from './ui/ledgerTree';
import { CodeRoofStatusBar } from './ui/statusBar';

let output: vscode.OutputChannel;
let own: OwnAiCheck | undefined;
let pilot: Autopilot | undefined;
let ledger: LedgerService | undefined;
let watcher: InboxWatcher | undefined;
let tree: LedgerTreeProvider;
let statusBar: CodeRoofStatusBar;
let viewer: TurnViewer;
let classifier: ClassifierService;
let dashboard: DashboardPanel;
let menu: MenuViewProvider;
let decisions: DecisionSync;
let evidence: EvidenceWatcher;
let recap: RecapScheduler;
let treeView: vscode.TreeView<unknown>;
let distDir = '';

function log(msg: string) {
  output.appendLine(`[${new Date().toLocaleTimeString()}] ${msg}`);
}

function projectRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function stopRecordingSession() {
  watcher?.dispose();
  pilot?.setLedger(undefined);
  ledger?.dispose();
  watcher = undefined;
  ledger = undefined;
}

/** Wires one project's ledger into the watcher, sidebar, status bar and viewer. */
function startRecordingSession(root: string) {
  stopRecordingSession();
  // Keep the project's hook + CLI copies in step with this extension version.
  try {
    const t = installTools(root, distDir);
    if (updateHooks(root)) log('Hook updated: the old code of a file is now kept before the AI changes it.');
    log(t.cli ? 'CLI ready: node .coderoof/bin/coderoof.js summary|status|pdf|docx|md' : 'CLI not found in the extension build.');
    if (t.skills.installed.length) log(`Chat commands ready: ${t.skills.installed.map(n => '/' + n).join(' ')}`);
    if (t.skills.skipped.length) log(`Kept your own skills with the same name (CodeRoof's not installed): ${t.skills.skipped.join(', ')}`);
  } catch (err) {
    log(`Could not update .coderoof/bin: ${String(err)}`);
  }
  markActive(root);
  const l = new LedgerService(root);
  ledger = l;
  const problem = l.loadProblem();
  if (problem) { log(problem); void vscode.window.showWarningMessage(problem); }
  checkNodeOnPath();
  watcher = new InboxWatcher(l, log, ids => { own?.captured(l, ids); void pilot?.captured(l, ids); });
  tree.setLedger(l);
  statusBar.setLedger(l);
  viewer.setLedger(l);
  dashboard.setLedger(l);
  menu.setLedger(l);
  recap.setLedger(l);
  decisions.setLedger(l);
  evidence.setLedger(l);
  pilot?.setLedger(l);
  // One-line summary at the top of the sidebar.
  const summarize = () => {
    const c = l.counts();
    const total = l.turns().length;
    treeView.message = total
      ? `✓ ${c.AGREED} agreed · ✗ ${c.DISAGREED} · ○ ${c.OPEN}${c.NEEDS_REVIEW ? ` · ? ${c.NEEDS_REVIEW} to review` : ''}${l.recording ? '' : ' · ⏸ paused'}`
      : undefined;
  };
  summarize();
  l.onDidChange(summarize);
  // Every capture or status change → judge any answer that now has a follow-up message.
  l.onDidChange(() => { void classifier.run(l); });
  vscode.commands.executeCommand('setContext', 'coderoof.connected', true);
  // Our own files should never surprise anybody. Asked at most once in each window.
  const used = storage(root).total;
  if (used > 100 * 1024 * 1024) void vscode.window.showInformationMessage(`CodeRoof uses ${mb(used)} in this project.`, 'Clean up…').then(p => { if (p) void vscode.commands.executeCommand('coderoof.cleanUp'); });
  watcher.start();
  void classifier.run(l);
}

let nodeChecked = false;
/** The capture hook is run by Antigravity as `node ...`. Without Node.js on PATH, live capture can't work. */
/** Our bundles are built for this version (esbuild.mjs). */
const NODE_MIN = 20;
function checkNodeOnPath(): void {
  if (nodeChecked) return;
  nodeChecked = true;
  execFile('node', ['--version'], { timeout: 8000, windowsHide: true }, (err, stdout) => {
    const version = String(stdout).trim(), old = !err && Number(/^v?(\d+)/.exec(version)?.[1] ?? NODE_MIN) < NODE_MIN;
    if (!err && !old) { log(`Node.js ${version} found — live capture hook can run.`); return; }
    const msg = `${old ? `Your Node.js (${version}) is too old` : 'Node.js was not found'}, so Antigravity cannot run CodeRoof's hook. Answers are still picked up from chat history on every start and when you click Sync chats. Install Node.js ${NODE_MIN} or newer (nodejs.org), then restart Antigravity.`;
    log(msg);
    void vscode.window.showWarningMessage(msg, 'Sync chats now').then(p => {
      if (p) void vscode.commands.executeCommand('coderoof.ingestNow');
    });
  });
}

async function refreshClassifierInfo() {
  statusBar.setClassifierInfo(await classifier.describeActive());
}

export function activate(context: vscode.ExtensionContext) {
  output = vscode.window.createOutputChannel('CodeRoof');
  distDir = path.join(context.extensionPath, 'dist');
  tree = new LedgerTreeProvider();
  statusBar = new CodeRoofStatusBar();
  viewer = new TurnViewer();
  const account = new AccountService(context, log);
  classifier = new ClassifierService(account, log);
  dashboard = new DashboardPanel(context.extensionUri, account, classifier, log);
  recap = new RecapScheduler(context, log);
  decisions = new DecisionSync(log);
  evidence = new EvidenceWatcher(log, () => void vscode.commands.executeCommand('coderoof.openDashboard', 'NEEDS_REVIEW'));
  menu = new MenuViewProvider(context.extensionUri, account, classifier, view => dashboard.show(view), String(context.extension.packageJSON.version));
  treeView = vscode.window.createTreeView('coderoof.ledger', { treeDataProvider: tree as vscode.TreeDataProvider<unknown> });
  context.subscriptions.push(evidence);
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('coderoof')) {
        void classifier.checkLocal(true).then(refreshClassifierInfo);
        dashboard.refresh();
        menu.refresh();
      }
      if (e.affectsConfiguration('coderoof.recap')) recap.restart();
      if (e.affectsConfiguration('coderoof.evidence')) evidence.run();
      if (e.affectsConfiguration('coderoof.decisionSync')) decisions.run();
    }),
    account.onDidChange(() => { void refreshClassifierInfo(); }),
    output, tree, statusBar, viewer, account,
    treeView, dashboard, recap,
    vscode.commands.registerCommand('coderoof.openDashboard', (view?: unknown) => dashboard.show(typeof view === 'string' ? view : undefined)),
    menu,
    vscode.window.registerWebviewViewProvider(MenuViewProvider.viewId, menu),
    vscode.commands.registerCommand('coderoof.showRecap', () => recap.show(true)),
    decisions,
    vscode.commands.registerCommand('coderoof.openDecisions', async () => {
      decisions.run();
      const f = decisions.file();
      if (f && fs.existsSync(f)) await vscode.window.showTextDocument(vscode.Uri.file(f), { preview: true });
      else vscode.window.showInformationMessage('CodeRoof: no agreed decisions yet — ✓ Agree an answer and it appears in the decisions file the AI reads.');
    }),
    vscode.workspace.registerTextDocumentContentProvider(TURN_SCHEME, viewer),
    { dispose: stopRecordingSession },
  );
  own = new OwnAiCheck(log, distDir);
  pilot = new Autopilot(log, own, () => menu.refresh());
  menu.autopilotLine = l => pilot?.line(l) ?? '';
  context.subscriptions.push(own, pilot,
    vscode.commands.registerCommand('coderoof.toggleAutopilot', async () => {
      if (ledger && pilot) { await pilot.toggle(ledger); menu.refresh(); } else void vscode.window.showWarningMessage('CodeRoof: connect a project first.');
    }));
  log('CodeRoof activated.');

  const root = projectRoot();
  if (root && isConnected(root)) {
    log(`Project connected: ${root}`);
    startRecordingSession(root);
  } else {
    vscode.commands.executeCommand('setContext', 'coderoof.connected', false);
    log('Project not connected. Run "CodeRoof: Connect Project" to start recording.');
  }

  registerCommands(context, { ledger: () => ledger, log });
  registerVerifyCommands(context, () => ledger, log, distDir, own);
  registerDemoCommands(context, { ledger: () => ledger, log, hookJs: path.join(distDir, 'hook.js'), openDashboard: () => dashboard.show() });
  registerClassifierCommands(context, classifier, () => ledger, log, refreshClassifierInfo);
  registerReportCommands(context, () => ledger, log);
  registerRepairCommands(context, () => ledger, log);
  registerFeedbackCommand(context);
  registerCodebaseCommands(context, () => ledger, log, account);
  void refreshClassifierInfo();
  // Pick up plan changes made on the website (e.g. an upgrade) when the IDE starts.
  void account.refresh().then(ok => { if (ok && ledger) void classifier.run(ledger); });

  // Answers that waited for the AI (daily limit, server offline, AI busy) are retried every 10 minutes,
  // and right after the daily limit resets — no new chat message needed.
  let resetTimer: NodeJS.Timeout | undefined;
  const scheduleReset = () => {
    if (resetTimer) clearTimeout(resetTimer);
    const wait = account.limitedUntil() - Date.now();
    if (wait <= 0) return;
    resetTimer = setTimeout(async () => {
      await account.refresh();
      if (ledger) void classifier.run(ledger);
    }, Math.min(wait + 5_000, 2 ** 31 - 1));
  };
  scheduleReset();
  const retry = setInterval(() => { if (ledger) void classifier.run(ledger); }, 10 * 60_000);
  context.subscriptions.push(
    account.onDidChange(scheduleReset),
    { dispose: () => { clearInterval(retry); if (resetTimer) clearTimeout(resetTimer); } },
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('coderoof.connect', async () => {
      const r = projectRoot();
      if (!r) {
        vscode.window.showWarningMessage('CodeRoof: open a project folder first.');
        return;
      }
      try {
        const res = connectProject(r, path.join(distDir, 'hook.js'));
        log(`Connected. Hook installed at ${res.hookScript}`);
        if (gitignoreNeedsEntry(r)) {
          const pick = await vscode.window.showInformationMessage(
            'CodeRoof stores your chat ledger in .coderoof/. Add it to .gitignore?', 'Add', 'No');
          if (pick === 'Add') addGitignoreEntry(r);
        }
        startRecordingSession(r);
        vscode.window.showInformationMessage(
          'CodeRoof connected. Chats in this project are now recorded after every AI answer.');
      } catch (err) {
        log(`Connect failed: ${String(err)}`);
        vscode.window.showErrorMessage(`CodeRoof: ${err instanceof Error ? err.message : String(err)}`);
      }
    }),

    vscode.commands.registerCommand('coderoof.ingestNow', () => {
      if (!watcher || !ledger) {
        vscode.window.showWarningMessage('CodeRoof: project not connected. Run "CodeRoof: Connect Project".');
        return;
      }
      const res = watcher.syncNow();
      vscode.window.showInformationMessage(
        `CodeRoof: ${ledger.turns().length} turns recorded (${res?.added ?? 0} new).`);
    }),

    vscode.commands.registerCommand('coderoof.showLogs', () => {
      // Include the capture hook's own error log (it runs outside the editor and can't write here).
      if (ledger) {
        const tail = hookLogTail(ledger.root);
        if (tail.length) {
          output.appendLine(`--- last ${tail.length} line(s) of .coderoof/hook.log ---`);
          tail.forEach(line => output.appendLine(line));
          output.appendLine('---');
        }
      }
      output.show();
    }),
    vscode.commands.registerCommand('coderoof.resetProjectData', async () => {
      if (!ledger) { void vscode.window.showInformationMessage('CodeRoof: connect a project first.'); return; }
      const root = ledger.root;
      const n = ledger.turns().length;
      const pick = await vscode.window.showWarningMessage(
        `Reset CodeRoof data for this project?`,
        {
          modal: true,
          detail: `All ${n} recorded answer(s), their Agreed/Disagreed decisions and notes are cleared, and recording starts again from your next chat.\n\n` +
            '"Reset" deletes nothing: the files (also the stored code) are moved to .coderoof/reset-<date>/, so you can undo it.\n\n' +
            '"Delete for good" deletes them, and the files of earlier resets too. This cannot be undone.\n\nYour settings and chat commands stay.',
        },
        'Reset', 'Delete for good',
      );
      if (pick !== 'Reset' && pick !== 'Delete for good') return;
      stopRecordingSession();
      try {
        const res = resetProjectData(root);
        if (pick === 'Delete for good') deleteResets(root);
        log(res.folder ? `Reset: moved ${res.moved.join(', ')} to ${res.folder}` : 'Reset: nothing to move.');
        startRecordingSession(root);
        await decisions.run(); // the "decisions the AI follows" file empties too
        void vscode.window.showInformationMessage(
          pick === 'Delete for good' ? 'CodeRoof data deleted for good.' : res.folder ? `CodeRoof data reset. The old files are in .coderoof/${path.basename(res.folder)}.` : 'CodeRoof: there was no data to reset.');
      } catch (err) {
        log(`Reset failed: ${String(err)}`);
        startRecordingSession(root);
        void vscode.window.showErrorMessage(`CodeRoof: reset failed — ${String(err)}`);
      }
    }),

    vscode.commands.registerCommand('coderoof.cleanUp', async () => {
      const l = ledger;
      if (!l) { void vscode.window.showInformationMessage('CodeRoof: connect a project first.'); return; }
      const s = storage(l.root), old = oldAnswers(l.turns());
      const pick = await vscode.window.showQuickPick([
        { id: 'answers', label: `Old answers without a decision: ${old.length}`, detail: 'Older than 90 days, not agreed, not disagreed, no note' },
        { id: 'code', label: `Stored old and new code: ${mb(s.code)}`, detail: 'Code answers then come from the chat log of Antigravity, as long as it is there' },
        { id: 'resets', label: `Files of earlier resets: ${mb(s.resets)}`, detail: 'After this, those resets cannot be undone' },
        { id: 'remove', label: 'Remove CodeRoof from this project…', detail: 'Hook, chat commands and all data' },
      ], { title: `CodeRoof uses ${mb(s.total)} in this project (${mb(s.program)} program, ${mb(s.answers)} answers)`, placeHolder: 'What should be deleted?' });
      if (!pick) return;
      if (pick.id === 'remove') { await vscode.commands.executeCommand('coderoof.removeFromProject'); return; }
      if (pick.id === 'answers' && !old.length) { void vscode.window.showInformationMessage('CodeRoof: there are no old answers to delete.'); return; }
      const what = pick.id === 'answers' ? `${old.length} old answers without a decision` : pick.id === 'code' ? 'the stored code of all answers' : 'the files of earlier resets';
      if (await vscode.window.showWarningMessage(`Delete ${what}?`, { modal: true, detail: 'This cannot be undone.' }, 'Delete') !== 'Delete') return;
      try {
        if (pick.id === 'answers') l.deleteMany(old); else if (pick.id === 'code') deleteStoredCode(l.root); else deleteResets(l.root);
        log(`Clean up: deleted ${what}`);
        void vscode.window.showInformationMessage(`CodeRoof: deleted ${what}. It now uses ${mb(storage(l.root).total)}.`);
      } catch (err) {
        log(`Clean up failed: ${String(err)}`);
        void vscode.window.showErrorMessage('CodeRoof could not delete everything. See "CodeRoof: Show Logs".');
      }
    }),

    vscode.commands.registerCommand('coderoof.removeFromProject', async () => {
      const root = projectRoot();
      if (!root || !isConnected(root)) { void vscode.window.showInformationMessage('CodeRoof is not connected in this project.'); return; }
      const pick = await vscode.window.showWarningMessage('Remove CodeRoof from this project?', {
        modal: true,
        detail: `Deleted for good: all ${ledger?.turns().length ?? 0} recorded answers, your decisions and notes, the stored code, our hook and our chat commands.\n\n` +
          'Your own code, your other hooks and skills, and exported reports stay. Do this in each project before you uninstall CodeRoof.',
      }, 'Remove');
      if (pick !== 'Remove') return;
      stopRecordingSession();
      for (const part of [tree, statusBar, viewer, dashboard, menu, recap, decisions, evidence]) part.setLedger(undefined);
      vscode.commands.executeCommand('setContext', 'coderoof.connected', false);
      try {
        const res = removeFromProject(root);
        log(`Removed from ${root}: ${res.removed.join(', ')}`);
        if (res.kept.length) void vscode.window.showWarningMessage(`CodeRoof was removed, except: ${res.kept.join(', ')}`);
        else void vscode.window.showInformationMessage('CodeRoof was removed from this project.');
      } catch (err) {
        log(`Remove failed: ${String(err)}`);
        void vscode.window.showErrorMessage(`CodeRoof could not remove everything (${String(err)}). Close other windows of this project and delete the folder .coderoof by hand.`);
      }
    }),
  );
}

export function deactivate() {
  stopRecordingSession();
}
