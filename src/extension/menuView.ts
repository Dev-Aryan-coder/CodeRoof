// Sidebar "CodeRoof" menu: every action as a labelled button (no guessing what an icon means).

import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import { CODEROOF_AI } from '../core/cloud/switch';
import { olderCodeAnswerIds } from '../core/dashboard';
import { isDecisionTurn } from '../core/topics';
import { StatusCounts } from '../core/ledgerOps';
import { AccountService } from './accountService';
import { ClassifierService } from './classifierService';
import { LedgerService } from './ledgerService';

const ALLOWED = new Set([
  'connect', 'openDashboard', 'reviewQueue', 'ingestNow', 'exportReport', 'exportCodeReport', 'toggleRecording', 'toggleAutoCheck', 'toggleAutopilot', 'ownAi',
  'chooseClassifier', 'account', 'chooseServer', 'signIn', 'setVerifyKey', 'showRecap', 'showLogs', 'sendFeedback', 'openDecisions', 'loadDemoData', 'removeDemoData', 'createDemoProject', 'scanCodebase', 'explainCodebaseCloud', 'exportCodebaseGuide',
]);

export interface MenuState {
  /** Of the installed extension, from its own package.json. */
  version: string;
  connected: boolean;
  project: string | null;
  recording: boolean;
  autoCheck: boolean;
  autopilot: { on: boolean; line: string };
  ownAi: 'off' | 'verify' | 'always';
  counts: StatusCounts | null;
  total: number;
  /** Agreed answers that may replace an older decision (Phase 6). */
  replaceCount: number;
  /** Agreed decisions the AI reads in every chat. */
  decisionCount: number;
  demoCount: number;
  /** Answers that really need a decision (Needs review, minus older copies of re-asked code answers). */
  toDecide: number;
  mode: string;
  /** null = CodeRoof AI and accounts are switched off. */
  account: string | null;
}

export class MenuViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  static readonly viewId = 'coderoof.menu';
  autopilotLine: (l: LedgerService) => string = () => '';
  private view?: vscode.WebviewView;
  private ledger?: LedgerService;
  private ledgerSub?: vscode.Disposable;
  private timer?: NodeJS.Timeout;
  private readonly subs: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly account: AccountService,
    private readonly classifier: ClassifierService,
    private readonly openDashboard: (view?: string) => void,
    private readonly version: string,
  ) {
    this.subs.push(account.onDidChange(() => this.refresh()));
  }

  setLedger(ledger: LedgerService | undefined): void {
    this.ledgerSub?.dispose();
    this.ledger = ledger;
    this.ledgerSub = ledger?.onDidChange(() => this.refresh());
    this.refresh();
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.description = `v${this.version}`; // next to the title, also when the menu is scrolled
    const dir = vscode.Uri.joinPath(this.extensionUri, 'media', 'dashboard');
    view.webview.options = { enableScripts: true, localResourceRoots: [dir] };
    const nonce = crypto.randomBytes(16).toString('base64');
    const asset = (f: string) => view.webview.asWebviewUri(vscode.Uri.joinPath(dir, f));
    view.webview.html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${view.webview.cspSource}; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${asset('menu.css')}"></head>
<body><div id="root"></div><script nonce="${nonce}" src="${asset('menu.js')}"></script></body></html>`;
    view.webview.onDidReceiveMessage(async (m: { type?: string; name?: string; view?: string }) => {
      if (m.type === 'ready') return this.post();
      if (m.type === 'dashboard') return this.openDashboard(typeof m.view === 'string' ? m.view : undefined);
      if (m.type === 'command' && m.name && ALLOWED.has(m.name)) await vscode.commands.executeCommand(`coderoof.${m.name}`);
    }, undefined, this.subs);
    view.onDidChangeVisibility(() => { if (view.visible) this.refresh(); }, undefined, this.subs);
    view.onDidDispose(() => { this.view = undefined; }, undefined, this.subs);
  }

  refresh(): void {
    if (!this.view) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.post(); }, 100);
  }

  private async post(): Promise<void> {
    if (!this.view) return;
    const l = this.ledger;
    const info = this.account.info();
    const state: MenuState = {
      version: this.version,
      connected: !!l,
      project: l ? path.basename(l.root) : null,
      recording: l?.recording ?? false,
      autoCheck: l?.autoCheck === true,
      autopilot: { on: l?.autopilot === 'quick' || l?.autopilot === 'full', line: l ? this.autopilotLine(l) : '' },
      ownAi: l?.ownAi ?? 'off',
      counts: l ? l.counts() : null,
      total: l ? l.turns().length : 0,
      replaceCount: l ? l.turns().filter(t => t.supersedeSuggestion).length : 0,
      demoCount: l ? l.demoCount() : 0,
      toDecide: l ? (older => l.turns().filter(t => t.status === 'NEEDS_REVIEW' && !older.has(t.id)).length)(olderCodeAnswerIds(l.turns())) : 0,
      decisionCount: l ? l.turns().filter(t => t.status === 'AGREED' && isDecisionTurn(t)).length : 0,
      mode: await this.classifier.describeActive(),
      account: !CODEROOF_AI ? null : info ? `${info.user.planLabel}${info.usage ? ` · ${info.usage.used}/${info.usage.limit} today` : ''}` : 'Not signed in',
    };
    await this.view.webview.postMessage({ type: 'state', state });
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.ledgerSub?.dispose();
    for (const s of this.subs) s.dispose();
  }
}
