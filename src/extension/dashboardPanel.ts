// The CodeRoof dashboard: one editor tab with every answer as a card, filters, search and the side panels.
// Strict CSP: only our own script (nonce) and stylesheet; no remote content.

import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import { readable } from '../core/explain';
import { isFileCodeKind, Turn } from '../core/types';
import { acceptableSuggestions, AccountView, buildDashboardState, readSentToday } from '../core/dashboard';
import { DECISIONS_REL } from '../core/decisions';
import { fileModifiedIn } from '../core/reports/export';
import { preview } from '../core/ledgerOps';
import { CODEROOF_AI } from '../core/cloud/switch';
import { TurnStatus } from '../core/types';
import { AccountService } from './accountService';
import { ClassifierService } from './classifierService';
import { LedgerService } from './ledgerService';
import { decisionSyncEnabled } from './decisionSync';
import { turnUri } from './turnViewer';

/** Commands the webview may run — nothing else gets through. */
const ALLOWED_COMMANDS = new Set([
  'exportReport', 'exportPdf', 'exportWord', 'exportMarkdown', 'exportCodeReport', 'chooseClassifier', 'testClassifier',
  'account', 'signIn', 'setVerifyKey', 'explainCodebaseCloud', 'toggleRecording', 'reviewQueue', 'ingestNow', 'showLogs', 'openDecisions',
]);
const STATUSES = new Set<TurnStatus>(['AGREED', 'DISAGREED', 'OPEN', 'NEEDS_REVIEW']);

export class DashboardPanel implements vscode.Disposable {
  static readonly viewType = 'coderoof.dashboard';
  private panel?: vscode.WebviewPanel;
  private ledger?: LedgerService;
  private ledgerSub?: vscode.Disposable;
  private timer?: NodeJS.Timeout;
  private readonly subs: vscode.Disposable[] = [];
  private pendingView?: string;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly account: AccountService,
    private readonly classifier: ClassifierService,
    private readonly log: (m: string) => void,
  ) {
    this.subs.push(account.onDidChange(() => this.refresh()));
    // A saved / created / deleted file can make a code answer "changed since" — only files code answers are about.
    const touchesCodeAnswer = (uri: vscode.Uri) => {
      const l = this.ledger;
      if (!this.panel || !l) return;
      const rel = vscode.workspace.asRelativePath(uri, false).replace(/\\/g, '/').toLowerCase();
      if (l.turns().some(t => t.kind && (t.files ?? []).some(f => f.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase() === rel))) this.refresh();
    };
    this.subs.push(
      vscode.workspace.onDidSaveTextDocument(d => touchesCodeAnswer(d.uri)),
      vscode.workspace.onDidDeleteFiles(e => e.files.forEach(touchesCodeAnswer)),
      vscode.workspace.onDidCreateFiles(e => e.files.forEach(touchesCodeAnswer)),
    );
  }

  /** Code answers with their code. Kept, because the page is drawn again after every small change. */
  private readonly coded = new Map<string, { of: string; text: string }>();
  private withCode(root: string, t: Turn): Turn {
    if (!isFileCodeKind(t.kind)) return t;
    let c = this.coded.get(t.id);
    if (c?.of !== t.answer) this.coded.set(t.id, c = { of: t.answer, text: readable(root, t) });
    return { ...t, answer: c.text };
  }

  setLedger(ledger: LedgerService | undefined): void {
    this.ledgerSub?.dispose();
    this.ledger = ledger;
    this.ledgerSub = ledger?.onDidChange(() => this.refresh());
    this.refresh();
  }

  /** `view` = which list to show first (e.g. 'NEEDS_REVIEW' from the sidebar's "Decide now"). */
  show(view?: string): void {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Active);
      if (view) void this.panel.webview.postMessage({ type: 'setView', view });
      return;
    }
    this.pendingView = view;
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    const panel = vscode.window.createWebviewPanel(DashboardPanel.viewType, 'CodeRoof', vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(media, 'dashboard')],
    });
    panel.iconPath = vscode.Uri.joinPath(media, 'sidebar.svg');
    panel.webview.html = this.html(panel.webview);
    panel.webview.onDidReceiveMessage(m => this.onMessage(m), undefined, this.subs);
    panel.onDidDispose(() => { this.panel = undefined; }, undefined, this.subs);
    this.panel = panel;
  }

  /** Debounced: many ledger changes in a row → one update. */
  refresh(): void {
    if (!this.panel) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.post(); }, 120);
  }

  private async post(): Promise<void> {
    if (!this.panel) return;
    const l = this.ledger;
    const info = this.account.info();
    const account: AccountView = {
      signedIn: !!info,
      email: info?.user.email ?? null,
      plan: info?.user.planLabel ?? null,
      used: info?.usage?.used ?? null,
      limit: info?.usage?.limit ?? null,
      state: CODEROOF_AI ? await this.account.state() : 'off',
    };
    const state = buildDashboardState((l?.turns() ?? []).map(t => this.withCode(l!.root, t)), {
      project: l ? path.basename(l.root) : 'Not connected',
      recording: l?.recording ?? false,
      classifierMode: this.classifier.mode(),
      classifierDescription: await this.classifier.describeActive(),
      account,
      sentToday: l ? readSentToday(l.root) : [],
      decisionsFile: l && decisionSyncEnabled() ? DECISIONS_REL.replace(/\\/g, '/') : null,
      fileModified: l ? fileModifiedIn(l.root) : undefined,
    });
    await this.panel.webview.postMessage({ type: 'state', state });
  }

  private async onMessage(m: { type?: string; id?: string; ids?: unknown; status?: string; note?: string; name?: string; text?: string; accept?: unknown; file?: unknown; verdict?: unknown }) {
    const l = this.ledger;
    try {
      switch (m.type) {
        case 'ready':
          await this.post();
          if (this.pendingView) await this.panel?.webview.postMessage({ type: 'setView', view: this.pendingView });
          this.pendingView = undefined;
          return;
        case 'bulkStatus': {
          const ids = Array.isArray(m.ids) ? m.ids.filter((x): x is string => typeof x === 'string').slice(0, 5000) : [];
          if (!l || !ids.length || !STATUSES.has(m.status as TurnStatus)) return;
          const n = l.setStatusMany(ids.map(id => ({ id, status: m.status as TurnStatus })));
          this.log(`Dashboard: ${n} answer(s) marked ${m.status}`);
          return;
        }
        case 'acceptSuggestions': {
          if (!l) return;
          const list = acceptableSuggestions(l.turns());
          if (!list.length) return;
          const agree = list.filter(x => x.status === 'AGREED').length;
          const pick = await vscode.window.showWarningMessage(
            `Accept the AI's suggestion for ${list.length} answer(s)? ${agree} will become Agreed (and go in your report), ${list.length - agree} Disagreed.`,
            { modal: true }, 'Accept all');
          if (pick !== 'Accept all') return;
          const n = l.setStatusMany(list);
          this.log(`Dashboard: accepted ${n} AI suggestion(s)`);
          return;
        }
        case 'supersede': {
          if (!l || !m.id || !l.get(m.id)?.supersedeSuggestion) return;
          if (m.accept === true) {
            const old = l.acceptSupersede(m.id);
            if (old) this.log(`Replaced: "${preview(old.prompt, 50)}" → Superseded`);
          } else l.keepBoth(m.id);
          return;
        }
        case 'editTopic':
          if (l && m.id && l.get(m.id)) await vscode.commands.executeCommand('coderoof.setTopic', m.id);
          return;
        case 'setStatus':
          if (l && m.id && l.get(m.id) && STATUSES.has(m.status as TurnStatus)) l.setStatus(m.id, m.status as TurnStatus);
          return;
        case 'setNote':
          if (l && m.id && typeof m.note === 'string' && l.get(m.id)) l.setNote(m.id, m.note.slice(0, 4000));
          return;
        case 'setFileVerdict': {
          // The core checks the file is one the answer summarised.
          const v = m.verdict === 'AGREED' || m.verdict === 'DISAGREED' ? m.verdict : null;
          if (l && m.id && typeof m.file === 'string' && m.file.length < 500 && l.setFileVerdict(m.id, m.file, v)) {
            this.log(`Dashboard: ${m.file} summary → ${v ?? 'follows the answer'}`);
          }
          return;
        }
        case 'openEvidence': {
          // Only the file recorded for this answer — never a path chosen by the webview.
          const f = l && m.id ? l.get(m.id)?.evidence?.file : undefined;
          if (l && f) {
            const abs = path.resolve(l.root, f);
            if (!path.relative(l.root, abs).startsWith('..')) await vscode.window.showTextDocument(vscode.Uri.file(abs), { preview: true });
          }
          return;
        }
        case 'code':
          if (l && m.id && l.get(m.id)) {
            let files: ReturnType<LedgerService['fileChanges']> = null;
            try { files = l.fileChanges(m.id); } catch (err) { this.log(`Reading the code of an answer failed: ${String(err)}`); }
            void this.panel?.webview.postMessage({ type: 'code', id: m.id, files });
          }
          return;
        case 'openFile': {
          // Only a file the AI wrote for this answer, never any other path from the webview.
          const f = l && m.id ? l.get(m.id)?.wrote?.find(x => x === m.file) : undefined;
          if (l && f) await vscode.window.showTextDocument(vscode.Uri.file(path.join(l.root, f)), { preview: true, viewColumn: vscode.ViewColumn.Beside });
          return;
        }
        case 'deep':
          await vscode.commands.executeCommand('coderoof.deepCheck', m.id);
          break;
        case 'repair':
          await vscode.commands.executeCommand('coderoof.copyRepair', m.id);
          return;
        case 'suggestion':
          await vscode.commands.executeCommand('coderoof.showSuggestion', m.id);
          return;
        case 'verify':
          await vscode.commands.executeCommand('coderoof.verifyAnswer', m.id);
          break;
        case 'view':
          if (l && m.id && l.get(m.id)) await vscode.window.showTextDocument(turnUri(m.id), { preview: true, viewColumn: vscode.ViewColumn.Beside });
          return;
        case 'copy':
          if (typeof m.text === 'string' && m.text.length < 100) await vscode.env.clipboard.writeText(m.text);
          return;
        case 'command':
          if (m.name && ALLOWED_COMMANDS.has(m.name)) {
            await vscode.commands.executeCommand(`coderoof.${m.name}`);
            this.refresh();
          }
          return;
      }
    } catch (err) {
      this.log(`Dashboard action failed: ${String(err)}`);
    }
  }

  private html(webview: vscode.Webview): string {
    const nonce = crypto.randomBytes(16).toString('base64');
    const asset = (f: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'dashboard', f));
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource} data:; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${asset('dashboard.css')}">
<title>CodeRoof</title>
</head>
<body>
${DASHBOARD_BODY}
<script nonce="${nonce}" src="${asset('dashboard.js')}"></script>
</body>
</html>`;
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.ledgerSub?.dispose();
    this.panel?.dispose();
    for (const s of this.subs) s.dispose();
  }
}

/** Static page skeleton (no data in it — the data arrives by postMessage). Also used by the browser preview harness. */
export const DASHBOARD_BODY = `<header class="top">
  <div class="brand"><div class="logo">C</div><div style="min-width:0"><h1>CodeRoof</h1><div class="project" id="project"></div></div></div>
  <button class="rec" id="rec" data-cmd="toggleRecording"><span class="dot"></span><span id="rec-label">Recording</span></button>
  <span class="spacer"></span>
  <button class="btn" data-cmd="ingestNow" title="Read new chat answers now">Sync chats</button>
  <button class="btn primary" data-cmd="exportReport" title="Agreed answers only, word for word — 0 AI tokens">Export report</button>
</header>
<div class="layout">
  <nav class="nav" id="nav" aria-label="Views"></nav>
  <main class="main">
    <div class="toolbar">
      <label class="search"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg><input id="search" type="search" placeholder="Search answers, notes, files…  ( / )" aria-label="Search"></label>
      <div class="seg" id="mode" role="group" aria-label="Layout"><button data-mode="list">List</button><button data-mode="cards">Cards</button></div>
    </div>
    <div class="banner" id="banner"></div>
    <div class="selbar" id="selbar"></div>
    <div class="list" id="list"></div>
  </main>
  <aside class="side">
    <div class="panel" id="overview"></div>
    <div class="panel" id="labelling"></div>
    <div class="panel" id="account"></div>
    <div class="panel" id="privacy"></div>
    <div class="panel" id="commands"></div>
  </aside>
</div>
<div class="toast" id="toast" role="status"></div>`;
