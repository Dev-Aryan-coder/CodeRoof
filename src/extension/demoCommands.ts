// Phase 11 — judges-demo helpers:
//  - CodeRoof: Load Demo Data      → a realistic session in the ledger (works with no Wi-Fi / no AI)
//  - CodeRoof: Remove Demo Data    → takes only those answers out again
//  - CodeRoof: Create Demo Project → copies a tiny todo API, connects it, opens it (optionally with demo data)

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { loadDemoData } from '../core/demoData';
import { connectProject } from '../core/install';
import { LedgerStore } from '../core/store';
import { LedgerService } from './ledgerService';

/** Sets every copied demo file's time to 3 days ago, so the Code Report doesn't flag "file changed after this answer". */
function backdate(dir: string): void {
  const when = new Date(Date.now() - 3 * 86_400_000);
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) backdate(p);
    else fs.utimesSync(p, when, when);
  }
}

export function registerDemoCommands(
  context: vscode.ExtensionContext,
  deps: { ledger: () => LedgerService | undefined; log: (m: string) => void; hookJs: string; openDashboard: () => void },
) {
  const reg = (id: string, fn: () => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));

  reg('coderoof.loadDemoData', async () => {
    const l = deps.ledger();
    if (!l) {
      vscode.window.showWarningMessage('CodeRoof: connect a project first (or run "CodeRoof: Create Demo Project").');
      return;
    }
    const real = l.turns().length - l.demoCount();
    const pick = await vscode.window.showInformationMessage(
      'Load the CodeRoof demo session?',
      { modal: true, detail: `Adds 13 sample answers (a todo API being built: agreed, disagreed, a database change of mind, answers to decide, code answers).${real ? ` Your ${real} real answer(s) are not changed.` : ''} Remove them any time with "CodeRoof: Remove Demo Data".` },
      'Load demo data');
    if (pick !== 'Load demo data') return;
    const n = l.loadDemo();
    deps.log(`Demo data loaded: ${n} answers`);
    deps.openDashboard();
  });

  reg('coderoof.removeDemoData', () => {
    const l = deps.ledger();
    const n = l?.removeDemo() ?? 0;
    vscode.window.showInformationMessage(n ? `CodeRoof: removed ${n} demo answers. Your real answers are unchanged.` : 'CodeRoof: no demo answers to remove.');
  });

  reg('coderoof.createDemoProject', async () => {
    const parent = await vscode.window.showOpenDialog({
      canSelectFolders: true, canSelectFiles: false, canSelectMany: false,
      openLabel: 'Create demo project here', title: 'CodeRoof: where should the demo project (todo-api) go?',
    });
    if (!parent?.[0]) return;
    let target = path.join(parent[0].fsPath, 'coderoof-demo-todo-api');
    for (let i = 2; fs.existsSync(target); i++) target = path.join(parent[0].fsPath, `coderoof-demo-todo-api-${i}`);

    const withData = await vscode.window.showQuickPick(
      [
        { label: '$(beaker) With demo answers', description: 'Dashboard and reports work right away — best for the judges', value: true },
        { label: '$(circle-outline) Empty', description: 'Record your own chat live', value: false },
      ],
      { title: 'CodeRoof demo project', placeHolder: 'Start with the demo answers already recorded?' },
    );
    if (!withData) return;

    try {
      fs.cpSync(path.join(context.extensionPath, 'demo', 'todo-api'), target, { recursive: true });
      backdate(target); // the demo answers talk about these files — they must look older than the answers
      const gi = path.join(target, '.gitignore');
      if (!fs.existsSync(gi)) fs.writeFileSync(gi, 'node_modules/\n.coderoof/\n');
      connectProject(target, deps.hookJs);
      if (withData.value) {
        const store = new LedgerStore(target).load();
        loadDemoData(store);
        store.save();
      }
      deps.log(`Demo project created: ${target}`);
      await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(target), { forceNewWindow: false });
    } catch (err) {
      deps.log(`Create demo project failed: ${String(err)}`);
      vscode.window.showErrorMessage(`CodeRoof: could not create the demo project — ${err instanceof Error ? err.message : String(err)}`);
    }
  });
}
