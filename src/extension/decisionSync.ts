// Phase 6 — keeps .agents/rules/coderoof-decisions.md in step with the agreed answers (2 s after any change),
// so Antigravity's agent sees the project's decisions in every new chat. Setting: coderoof.decisionSync.enabled.

import * as path from 'path';
import * as vscode from 'vscode';
import { DECISIONS_REL, syncDecisions } from '../core/decisions';
import { LedgerService } from './ledgerService';

export const decisionSyncEnabled = () => vscode.workspace.getConfiguration('coderoof').get<boolean>('decisionSync.enabled', true);

export class DecisionSync implements vscode.Disposable {
  private ledger?: LedgerService;
  private sub?: vscode.Disposable;
  private timer?: NodeJS.Timeout;

  constructor(private readonly log: (m: string) => void) {}

  setLedger(l: LedgerService | undefined): void {
    this.sub?.dispose();
    this.ledger = l;
    this.sub = l?.onDidChange(() => this.schedule());
    this.run(); // first sync right away (also writes the file for projects that already have decisions)
  }

  /** Debounced: many quick decisions = one write. */
  schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run(), 2000);
  }

  run(): void {
    const l = this.ledger;
    if (!l || !decisionSyncEnabled()) return;
    try {
      const r = syncDecisions(l.root, l.turns());
      if (r === 'written') this.log(`Decisions updated for the AI: ${DECISIONS_REL}`);
      if (r === 'removed') this.log(`No agreed decisions left — removed ${DECISIONS_REL}`);
      if (r === 'skipped') this.log(`${DECISIONS_REL} was not written by CodeRoof — left as it is`);
    } catch (err) {
      this.log(`Decision Sync failed: ${String(err)}`);
    }
  }

  file(): string | undefined { return this.ledger ? path.join(this.ledger.root, DECISIONS_REL) : undefined; }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.sub?.dispose();
  }
}
