// Read-only Markdown view of one turn (opened when you click a turn in the sidebar).

import * as vscode from 'vscode';
import { readable } from '../core/explain';
import { LedgerService } from './ledgerService';
import { turnMarkdown } from './ui/present';

export const TURN_SCHEME = 'coderoof-turn';

export function turnUri(id: string): vscode.Uri {
  // The path is what the tab shows, the id travels in the query.
  return vscode.Uri.from({ scheme: TURN_SCHEME, path: '/CodeRoof answer.md', query: id });
}

export class TurnViewer implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changed.event;
  private ledger?: LedgerService;
  private sub?: vscode.Disposable;

  setLedger(ledger: LedgerService | undefined): void {
    this.sub?.dispose();
    this.ledger = ledger;
    // Re-render open turn views when a status changes.
    this.sub = ledger?.onDidChange(() => {
      for (const doc of vscode.workspace.textDocuments) {
        if (doc.uri.scheme === TURN_SCHEME) this.changed.fire(doc.uri);
      }
    });
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    const t = this.ledger?.get(uri.query);
    return t ? turnMarkdown(t, readable(this.ledger?.root, t)) : '# Turn not found\n\nIt may have been deleted.';
  }

  dispose(): void {
    this.sub?.dispose();
    this.changed.dispose();
  }
}
