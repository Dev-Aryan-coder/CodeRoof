import * as path from 'path';
import * as vscode from 'vscode';
import { isConnected } from '../core/config';
import { addGitignoreEntry, connectProject, gitignoreNeedsEntry } from '../core/install';
import { AccountService } from './accountService';
import { ClassifierService } from './classifierService';
import { registerClassifierCommands } from './classifierCommands';
import { registerCommands } from './commands';
import { registerReportCommands } from './reportCommands';
import { InboxWatcher } from './inboxWatcher';
import { LedgerService } from './ledgerService';
import { TURN_SCHEME, TurnViewer } from './turnViewer';
import { LedgerTreeProvider } from './ui/ledgerTree';
import { CodeRoofStatusBar } from './ui/statusBar';

let output: vscode.OutputChannel;
let ledger: LedgerService | undefined;
let watcher: InboxWatcher | undefined;
let tree: LedgerTreeProvider;
let statusBar: CodeRoofStatusBar;
let viewer: TurnViewer;
let classifier: ClassifierService;

function log(msg: string) {
  output.appendLine(`[${new Date().toLocaleTimeString()}] ${msg}`);
}

function projectRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function stopRecordingSession() {
  watcher?.dispose();
  ledger?.dispose();
  watcher = undefined;
  ledger = undefined;
}

/** Wires one project's ledger into the watcher, sidebar, status bar and viewer. */
function startRecordingSession(root: string) {
  stopRecordingSession();
  const l = new LedgerService(root);
  ledger = l;
  watcher = new InboxWatcher(l, log);
  tree.setLedger(l);
  statusBar.setLedger(l);
  viewer.setLedger(l);
  // Every capture or status change → judge any answer that now has a follow-up message.
  l.onDidChange(() => { void classifier.run(l); });
  vscode.commands.executeCommand('setContext', 'coderoof.connected', true);
  watcher.start();
  void classifier.run(l);
}

async function refreshClassifierInfo() {
  statusBar.setClassifierInfo(await classifier.describeActive());
}

export function activate(context: vscode.ExtensionContext) {
  output = vscode.window.createOutputChannel('CodeRoof');
  tree = new LedgerTreeProvider();
  statusBar = new CodeRoofStatusBar();
  viewer = new TurnViewer();
  const account = new AccountService(context, log);
  classifier = new ClassifierService(account, log);
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('coderoof')) {
        void classifier.checkLocal(true).then(refreshClassifierInfo);
      }
    }),
    account.onDidChange(() => { void refreshClassifierInfo(); }),
    output, tree, statusBar, viewer, account,
    vscode.window.registerTreeDataProvider('coderoof.ledger', tree),
    vscode.workspace.registerTextDocumentContentProvider(TURN_SCHEME, viewer),
    { dispose: stopRecordingSession },
  );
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
  registerClassifierCommands(context, classifier, () => ledger, log, refreshClassifierInfo);
  registerReportCommands(context, () => ledger, log);
  void refreshClassifierInfo();
  // Pick up plan changes made on the website (e.g. an upgrade) when the IDE starts.
  void account.refresh().then(ok => { if (ok && ledger) void classifier.run(ledger); });

  context.subscriptions.push(
    vscode.commands.registerCommand('coderoof.connect', async () => {
      const r = projectRoot();
      if (!r) {
        vscode.window.showWarningMessage('CodeRoof: open a project folder first.');
        return;
      }
      try {
        const res = connectProject(r, path.join(context.extensionPath, 'dist', 'hook.js'));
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

    vscode.commands.registerCommand('coderoof.showLogs', () => output.show()),
  );
}

export function deactivate() {
  stopRecordingSession();
}
