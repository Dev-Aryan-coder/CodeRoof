// Watches .coderoof/inbox.jsonl and ingests new chat turns.
// Uses a file watcher plus a slow poll as backup (watchers on dot-folders can be unreliable).

import * as fs from 'fs';
import * as vscode from 'vscode';
import { readAutoChecks } from '../core/autoCheck';
import { coderoofPaths } from '../core/paths';
import { LedgerService } from './ledgerService';
import { notifyCaptured } from './ui/notifications';

const DEBOUNCE_MS = 400;
const POLL_MS = 5000;

export class InboxWatcher implements vscode.Disposable {
  private fsWatcher?: vscode.FileSystemWatcher;
  private poll?: NodeJS.Timeout;
  private debounce?: NodeJS.Timeout;
  private lastSize = -1;

  constructor(
    private readonly ledger: LedgerService,
    private readonly log: (msg: string) => void,
    private readonly onCaptured: (ids: string[]) => void = () => {},
  ) {}

  start(): void {
    // Catch up on anything that happened while the editor was closed.
    this.run(true);

    this.fsWatcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(this.ledger.root, '.coderoof/inbox.jsonl'));
    this.fsWatcher.onDidChange(() => this.schedule());
    this.fsWatcher.onDidCreate(() => this.schedule());

    this.poll = setInterval(() => {
      // Another window on the same project may have saved decisions.
      try { if (this.ledger.reloadIfChanged()) this.log('Ledger changed on disk (another window?) — reloaded.'); } catch (err) { this.log(`Reload failed: ${String(err)}`); }
      if (this.inboxSize() !== this.lastSize) this.schedule();
    }, POLL_MS);
  }

  /** Sync now (also re-reads every known chat). */
  syncNow() { return this.run(true); }

  private inboxSize(): number {
    try { return fs.statSync(coderoofPaths(this.ledger.root).inbox).size; } catch { return 0; }
  }

  private schedule(): void {
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.run(false), DEBOUNCE_MS);
  }

  private run(catchUp: boolean) {
    try {
      this.ledger.reloadIfChanged();
      this.lastSize = this.inboxSize();
      const res = this.ledger.ingest(catchUp);
      if (res.added || res.updated) {
        this.log(`Captured: +${res.added} new, ${res.updated} updated (total ${this.ledger.turns().length}).`);
      }
      // Live captures only — no popups for older messages caught up on startup or manual sync.
      this.tellAutoChecks(catchUp);
      if (!catchUp) { if (!/quick|full/.test(this.ledger.autopilot ?? '')) notifyCaptured(this.ledger, res.addedIds, this.log); this.onCaptured(res.addedIds); }
      if (res.skippedCommands) this.log(`Skipped ${res.skippedCommands} CodeRoof command(s).`);
      if (res.skippedPaused) this.log(`Skipped ${res.skippedPaused} message(s) sent while recording was paused.`);
      if (res.badLines) this.log(`${res.badLines} unreadable inbox line(s) moved to pending.jsonl.`);
      for (const e of res.errors) this.log(`Error: ${e}`);
      return res;
    } catch (err) {
      this.log(`Ingest failed: ${String(err)}`);
      return undefined;
    }
  }

  private lastAuto = '';
  /** The hook works outside of the editor. What it sent back to the AI is told here. */
  private tellAutoChecks(silent: boolean): void {
    const all = readAutoChecks(this.ledger.root), fresh = all.filter(e => e.at > this.lastAuto);
    if (all.length) this.lastAuto = all[all.length - 1].at;
    if (silent) return;
    for (const e of fresh) {
      if (e.sent[0]?.startsWith('not explained: ')) { this.log(`Explanation was not complete, ${e.sent.length} piece(s) went back to the AI: ${e.sent.join(' | ')}`); vscode.window.setStatusBarMessage(`$(sync) CodeRoof asked the AI to explain ${e.sent.length} more ${e.sent.length === 1 ? 'piece' : 'pieces'} of code`, 15_000); }
      else if (e.sent.length) { this.log(`Check by itself: ${e.sent.length} sentence(s) went back to the AI: ${e.sent.join(' | ')}`); vscode.window.setStatusBarMessage(`$(sync) CodeRoof sent ${e.sent.length} untrue ${e.sent.length === 1 ? 'sentence' : 'sentences'} back to the AI`, 15_000); }
      else if (e.left?.length) { this.log(`Check by itself: still not true: ${e.left.join(' | ')}`); void vscode.window.showWarningMessage(`CodeRoof: the AI corrected itself, but ${e.left.length === 1 ? 'one sentence is' : `${e.left.length} sentences are`} still not true: "${e.left[0]}"`); }
      else if (/quick|full/.test(this.ledger.autopilot ?? '')) { this.log('Check by itself: the AI repaired it.'); vscode.window.setStatusBarMessage('$(check) CodeRoof found something untrue, and the AI repaired it', 15_000); }
      else { this.log('Check by itself: the AI repaired it.'); void vscode.window.showInformationMessage('CodeRoof found something untrue in the answer. The AI repaired it, and now nothing wrong is found.'); }
    }
  }

  dispose(): void {
    this.fsWatcher?.dispose();
    clearInterval(this.poll);
    clearTimeout(this.debounce);
  }
}
