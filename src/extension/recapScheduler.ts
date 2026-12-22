// The recap popup ("3 new answers · 2 agreed · 1 needs your review") every N minutes — only when something changed.

import * as vscode from 'vscode';
import { buildRecap, RecapSnapshot, snapshotOf } from '../core/dashboard';
import { LedgerService } from './ledgerService';

const SNAPSHOT_KEY = 'coderoof.recapSnapshot';
const SNOOZE_KEY = 'coderoof.recapSnoozedUntil';

export class RecapScheduler implements vscode.Disposable {
  private timer?: NodeJS.Timeout;
  private ledger?: LedgerService;
  private showing = false;

  constructor(private readonly context: vscode.ExtensionContext, private readonly log: (m: string) => void) {
    this.restart();
  }

  private minutes(): number {
    return vscode.workspace.getConfiguration('coderoof').get<number>('recap.intervalMinutes', 15);
  }

  setLedger(ledger: LedgerService | undefined): void {
    this.ledger = ledger;
    // First time in this project: start from now, so old answers don't trigger a recap.
    if (ledger && !this.context.workspaceState.get<RecapSnapshot>(SNAPSHOT_KEY)) {
      void this.context.workspaceState.update(SNAPSHOT_KEY, snapshotOf(ledger.turns()));
    }
  }

  /** Re-reads the interval (call on settings change). 0 = off. */
  restart(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    const m = this.minutes();
    if (m > 0) this.timer = setInterval(() => { void this.show(false); }, Math.max(1, m) * 60_000);
  }

  /** `force` = the "Show Recap Now" command: shows even when snoozed, and says so when nothing changed. */
  async show(force: boolean): Promise<void> {
    const l = this.ledger;
    if (!l || this.showing) return;
    if (!force && Date.now() < this.context.workspaceState.get<number>(SNOOZE_KEY, 0)) return;
    const last = this.context.workspaceState.get<RecapSnapshot>(SNAPSHOT_KEY) ?? {};
    const recap = buildRecap(l.turns(), last);
    if (!recap) {
      if (force) vscode.window.showInformationMessage('CodeRoof: nothing new since the last recap.', 'Open Dashboard')
        .then(p => { if (p) void vscode.commands.executeCommand('coderoof.openDashboard'); });
      return;
    }
    // Snapshot now, so the same changes are never announced twice.
    await this.context.workspaceState.update(SNAPSHOT_KEY, snapshotOf(l.turns()));
    this.log(recap.text);
    const buttons = [recap.needReview ? 'Review' : 'Open Dashboard', 'Export PDF', 'Snooze 1h'];
    this.showing = true;
    try {
      const pick = await vscode.window.showInformationMessage(recap.text, ...buttons);
      if (pick === 'Review') await vscode.commands.executeCommand('coderoof.reviewQueue');
      if (pick === 'Open Dashboard') await vscode.commands.executeCommand('coderoof.openDashboard');
      if (pick === 'Export PDF') await vscode.commands.executeCommand('coderoof.exportPdf');
      if (pick === 'Snooze 1h') await this.context.workspaceState.update(SNOOZE_KEY, Date.now() + 3600_000);
    } finally {
      this.showing = false;
    }
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
