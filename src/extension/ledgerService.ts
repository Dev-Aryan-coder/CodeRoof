// One shared ledger per window: the watcher, commands, status bar and sidebar all use this instance,
// so nobody overwrites anybody else's changes.

import type { DeepCheck } from '../core/verify/deep';
import * as vscode from 'vscode';
import { applyVerdict } from '../core/classifier/chain';
import { setFileVerdict } from '../core/codebase/summaries';
import { applyEvidence, EvidenceChange } from '../core/evidence';
import { Verdict } from '../core/classifier/types';
import { readConfig, writeConfig } from '../core/config';
import { answerFiles, earlierFiles, FileChange, toChanges } from '../core/fileChanges';
import { forgetAnswerCode, tidyCode, TurnFile } from '../core/codeStore';
import { markActive } from '../core/housekeeping';
import { ingest, IngestResult } from '../core/ingest';
import { countByStatus, setManualStatus, StatusCounts } from '../core/ledgerOps';
import { LedgerStore } from '../core/store';
import { isDemo, loadDemoData, removeDemoData } from '../core/demoData';
import { writeSummary } from '../core/summary';
import { acceptSupersede, keepBoth, refreshDerived, setTopic } from '../core/topics';
import { Turn, TurnStatus } from '../core/types';
import type { Verification } from '../core/verify/types';

export class LedgerService implements vscode.Disposable {
  private store: LedgerStore;
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;
  /** Every change: recompute topics + replacement suggestions, then refresh .coderoof/summary.md and the UI. */
  private readonly changed = {
    fire: () => {
      if (refreshDerived(this.store.all())) this.store.save();
      writeSummary(this.root, this.store.all(), this.recording);
      this.emitter.fire();
    },
  };

  constructor(readonly root: string) {
    this.store = new LedgerStore(root).load();
    if (refreshDerived(this.store.all())) this.store.save(); // older ledgers get topics + suggestions
    writeSummary(root, this.store.all(), this.recording);
  }

  /** Set when the ledger had to be repaired on load (shown once by the extension). */
  loadProblem(): string | null {
    switch (this.store.loadOutcome) {
      case 'recovered-backup':
        return `CodeRoof's ledger was damaged, so it was restored from the backup (ledger.json.bak). The last change or two may be missing.${this.store.corruptCopy ? ` The damaged file was kept as ${this.store.corruptCopy}.` : ''}`;
      case 'reset-corrupt':
        return `CodeRoof's ledger was damaged and had no usable backup, so it started fresh — your chats are read again from Antigravity's history.${this.store.corruptCopy ? ` The damaged file was kept as ${this.store.corruptCopy}.` : ''}`;
      default:
        return null;
    }
  }

  /** Picks up changes another window (same project) saved. */
  reloadIfChanged(): boolean {
    if (!this.store.reloadIfChanged()) return false;
    writeSummary(this.root, this.store.all(), this.recording);
    this.emitter.fire();
    return true;
  }

  turns(): readonly Turn[] { return this.store.all(); }
  get(id: string): Turn | undefined { return this.store.get(id); }
  /** Files of one answer with old and new text. null = neither our copy nor the chat log is there. */
  answerFiles(id: string): TurnFile[] | null {
    const t = this.store.get(id);
    return t ? answerFiles(this.root, t, this.store.getTranscriptPath(t.sessionId)) : null;
  }
  earlierFiles(id: string): string[] | null {
    const t = this.store.get(id);
    return t ? earlierFiles(this.root, t, this.store.all(), this.store.getTranscriptPath(t.sessionId)) : null;
  }
  fileChanges(id: string): FileChange[] | null {
    const f = this.answerFiles(id);
    return f && toChanges(this.root, f);
  }
  transcriptPath(sessionId: string): string | undefined { return this.store.getTranscriptPath(sessionId); }
  latest(): Turn | undefined { return this.store.latest(); }
  counts(): StatusCounts { return countByStatus(this.store.all()); }

  ingest(catchUp: boolean): IngestResult {
    const res = ingest(this.root, this.store, { catchUp });
    markActive(this.root);
    if (res.added || res.updated) this.changed.fire();
    return res;
  }

  setStatus(id: string, status: TurnStatus, note?: string): Turn {
    const t = setManualStatus(this.store, id, status, note);
    this.store.save();
    this.changed.fire();
    return t;
  }

  /** Bulk decision (dashboard "Agree all", "Accept AI suggestions"): one save, one refresh. Returns how many changed. */
  setStatusMany(changes: readonly { id: string; status: TurnStatus }[]): number {
    let n = 0;
    for (const c of changes) {
      if (!this.store.get(c.id)) continue;
      setManualStatus(this.store, c.id, c.status);
      n++;
    }
    if (n) {
      this.store.save();
      this.changed.fire();
    }
    return n;
  }

  /** Phase 9: code found in / removed from a project file. One save, one refresh. */
  applyEvidence(changes: readonly EvidenceChange[]): number {
    const n = applyEvidence(this.store.all(), changes);
    if (n) { this.store.save(); this.changed.fire(); }
    return n;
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

  /** "Yes, this replaces it": the older answer becomes Superseded. Returns the older answer. */
  acceptSupersede(id: string): Turn | null {
    const old = acceptSupersede(this.store, id);
    if (old) { this.store.save(); this.changed.fire(); }
    return old;
  }

  /** "No, keep both": never suggest this pair again. */
  keepBoth(id: string): void {
    if (keepBoth(this.store, id)) { this.store.save(); this.changed.fire(); }
  }

  /** Phase 11: fills in the judges-demo answers (replacing earlier demo answers; real ones stay). */
  loadDemo(): number {
    const n = loadDemoData(this.store);
    this.store.save();
    this.changed.fire();
    return n;
  }

  removeDemo(): number {
    const n = removeDemoData(this.store);
    if (n) { this.store.save(); this.changed.fire(); }
    return n;
  }

  /** W5: adds an answer CodeRoof made itself (CodeRoof AI file explanations). */
  addTurn(turn: Turn): void {
    this.store.upsert(turn);
    this.store.save();
    this.changed.fire();
  }

  demoCount(): number { return this.store.all().filter(isDemo).length; }

  /** Manual topic ('' clears it). */
  setTopic(id: string, topic: string): string | null {
    const t = setTopic(this.store, id, topic);
    this.store.save();
    this.changed.fire();
    return t;
  }

  /** Phase 13: ✓/✗ (or clear) for one file summary of a /codebase-understand answer. */
  setFileVerdict(id: string, file: string, verdict: 'AGREED' | 'DISAGREED' | null): boolean {
    const t = this.store.get(id);
    if (!t || !setFileVerdict(t, file, verdict)) return false;
    this.store.save();
    this.changed.fire();
    return true;
  }

  /** Verifier: keeps the last check with the answer. Status and who decided it stay the same. */
  setDeep(id: string, d: DeepCheck | null): void {
    this.store.reloadIfChanged();
    const t = this.store.get(id);
    if (!t) return;
    t.deep = d;
    this.store.save();
    this.changed.fire();
  }
  setVerification(id: string, v: Verification): void {
    this.store.reloadIfChanged();
    const t = this.store.get(id);
    if (!t) return;
    t.verification = v;
    this.store.save();
    this.changed.fire();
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
      try { forgetAnswerCode(this.root, id); } catch { /* the answer itself is what matters */ }
      this.store.save();
      this.changed.fire();
    }
  }

  /** Deletes for good: also the backup of the ledger must not hold them any more. */
  deleteMany(ids: readonly string[]): void {
    for (const id of ids) if (this.store.delete(id)) forgetAnswerCode(this.root, id, false);
    tidyCode(this.root, undefined, true);
    this.store.save(); this.store.save();
    this.changed.fire();
  }

  /** undefined: the user was not asked yet. */
  get autoCheck(): boolean | undefined { return readConfig(this.root).autoCheck; }
  setAutoCheck(on: boolean): void { writeConfig(this.root, { ...readConfig(this.root), autoCheck: on }); this.emitter.fire(); }
  get autopilot(): 'off' | 'quick' | 'full' | undefined { return readConfig(this.root).autopilot; }
  setAutopilot(mode: 'off' | 'quick' | 'full'): void { writeConfig(this.root, { ...readConfig(this.root), autopilot: mode, ...(mode === 'off' ? {} : { autoCheck: true }) }); this.emitter.fire(); }
  get ownAi(): 'off' | 'verify' | 'always' | undefined { return readConfig(this.root).ownAi; }
  setOwnAi(mode: 'off' | 'verify' | 'always'): void { writeConfig(this.root, { ...readConfig(this.root), ownAi: mode }); this.emitter.fire(); }
  get recording(): boolean { return readConfig(this.root).recording; }

  setRecording(on: boolean): void {
    // Pause period first, then config — so no message can slip in between.
    if (on) this.store.endPause(); else this.store.startPause();
    this.store.save();
    writeConfig(this.root, { ...readConfig(this.root), recording: on });
    this.changed.fire();
  }

  dispose(): void { this.emitter.dispose(); }
}
