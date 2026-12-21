// One shared ledger per window: the watcher, commands, status bar and sidebar all use this instance,
// so nobody overwrites anybody else's changes.

import * as vscode from 'vscode';
import { applyVerdict } from '../core/classifier/chain';
import { Verdict } from '../core/classifier/types';
import { readConfig, writeConfig } from '../core/config';
import { ingest, IngestResult } from '../core/ingest';
import { countByStatus, setManualStatus, StatusCounts } from '../core/ledgerOps';
import { LedgerStore } from '../core/store';
import { Turn, TurnStatus } from '../core/types';

export class LedgerService implements vscode.Disposable {
  private store: LedgerStore;
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;

  constructor(readonly root: string) {
    this.store = new LedgerStore(root).load();
  }

  turns(): readonly Turn[] { return this.store.all(); }
  get(id: string): Turn | undefined { return this.store.get(id); }
  latest(): Turn | undefined { return this.store.latest(); }
  counts(): StatusCounts { return countByStatus(this.store.all()); }

  ingest(catchUp: boolean): IngestResult {
    const res = ingest(this.root, this.store, { catchUp });
    if (res.added || res.updated) this.changed.fire();
    return res;
  }

  setStatus(id: string, status: TurnStatus, note?: string): Turn {
    const t = setManualStatus(this.store, id, status, note);
    this.store.save();
    this.changed.fire();
    return t;
  }

  /** Writes a classifier verdict (no-op for turns already decided). */
  applyVerdict(id: string, verdict: Verdict | null, threshold: number): TurnStatus | null {
    const status = applyVerdict(this.store, id, verdict, threshold);
    if (status) {
      this.store.save();
      this.changed.fire();
    }
    return status;
  }

  /** Changes only the note (status and who decided it stay the same). */
  setNote(id: string, note: string): void {
    const t = this.store.get(id);
    if (!t) return;
    t.note = note.trim() === '' ? null : note.trim();
    t.updatedAt = new Date().toISOString();
    this.store.save();
    this.changed.fire();
  }

  delete(id: string): void {
    if (this.store.delete(id)) {
      this.store.save();
      this.changed.fire();
    }
  }

  get recording(): boolean { return readConfig(this.root).recording; }

  setRecording(on: boolean): void {
    // Pause period first, then config — so no message can slip in between.
    if (on) this.store.endPause(); else this.store.startPause();
    this.store.save();
    writeConfig(this.root, { ...readConfig(this.root), recording: on });
    this.changed.fire();
  }

  dispose(): void { this.changed.dispose(); }
}
