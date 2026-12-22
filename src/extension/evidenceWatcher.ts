// Phase 9 — Code-as-Evidence in the editor: when an AI answer's code lands in a project file, the answer counts
// as Agreed; if the code is taken out again within 30 minutes, "Disagreed?" goes to "To decide".
// Runs on new answers and on file changes (user saves and the agent's own writes). 0 AI, nothing leaves the PC.
// Setting: coderoof.evidence.enabled.

import * as path from 'path';
import * as vscode from 'vscode';
import { checkProject, evidenceCandidates, evidenceFile, watchedEvidence } from '../core/evidence';
import { LedgerService } from './ledgerService';

export const evidenceEnabled = () => vscode.workspace.getConfiguration('coderoof').get<boolean>('evidence.enabled', true);

const DEBOUNCE_MS = 1500;

export class EvidenceWatcher implements vscode.Disposable {
  private ledger?: LedgerService;
  private ledgerSub?: vscode.Disposable;
  private fsWatcher?: vscode.FileSystemWatcher;
  private timer?: NodeJS.Timeout;
  private changed = new Set<string>();
  private running = false;

  constructor(
    private readonly log: (m: string) => void,
    private readonly openToDecide: () => void,
  ) {}

  setLedger(l: LedgerService | undefined): void {
    this.ledgerSub?.dispose();
    this.fsWatcher?.dispose();
    this.ledger = l;
    this.changed.clear();
    if (!l) return;
    this.ledgerSub = l.onDidChange(() => this.schedule());
    this.fsWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(l.root, '**/*'));
    const onFile = (uri: vscode.Uri) => {
      const rel = path.relative(l.root, uri.fsPath).split(path.sep).join('/');
      if (rel.startsWith('..') || !evidenceFile(rel)) return;
      this.changed.add(rel);
      this.schedule();
    };
    this.fsWatcher.onDidChange(onFile);
    this.fsWatcher.onDidCreate(onFile);
    this.fsWatcher.onDidDelete(onFile);
    this.schedule();
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run(), DEBOUNCE_MS);
  }

  run(): void {
    const l = this.ledger;
    if (!l || this.running || !evidenceEnabled()) return;
    const turns = l.turns();
    const changed = [...this.changed];
    this.changed.clear();
    // Nothing to match and nothing under watch → no file reads at all.
    if (!evidenceCandidates(turns).length && !watchedEvidence(turns).length) return;
    this.running = true;
    try {
      const changes = checkProject(l.root, turns, changed);
      if (!changes.length) return;
      l.applyEvidence(changes);
      for (const c of changes) {
        const t = l.get(c.id);
        const q = t ? `"${t.prompt.replace(/\s+/g, ' ').slice(0, 50)}"` : c.id;
        if (c.kind === 'found') {
          this.log(`Evidence: ${q} → Agreed — its code is in ${c.file} (${c.matched}/${c.total} lines).`);
          vscode.window.setStatusBarMessage(`$(check) CodeRoof: answer marked Agreed — its code is in ${c.file}`, 8000);
        } else {
          this.log(`Evidence: ${q} — its code was taken out of ${c.file} → "Disagreed?" in To decide.`);
          void vscode.window.showInformationMessage(
            `CodeRoof: the code from ${q} was removed from ${c.file}. Did it not work?`, 'Decide now',
          ).then(p => { if (p) this.openToDecide(); });
        }
      }
    } catch (err) {
      this.log(`Evidence check failed: ${String(err)}`);
    } finally {
      this.running = false;
    }
  }

  dispose(): void {
    this.ledgerSub?.dispose();
    this.fsWatcher?.dispose();
    if (this.timer) clearTimeout(this.timer);
  }
}
