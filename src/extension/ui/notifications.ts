// Popup shown when a new AI answer is saved. Lets you decide right away (0 tokens),
// even while your cursor is in the chat box where keyboard shortcuts don't reach CodeRoof.

import * as vscode from 'vscode';
import { preview } from '../../core/ledgerOps';
import { LedgerService } from '../ledgerService';
import { decide } from '../reply';
import { turnUri } from '../turnViewer';

export function notifyCaptured(ledger: LedgerService, ids: string[], log: (m: string) => void): void {
  if (ids.length === 0) return;
  if (!vscode.workspace.getConfiguration('coderoof').get<boolean>('notifyOnCapture', true)) return;

  if (ids.length > 1) {
    vscode.window
      .showInformationMessage(`CodeRoof saved ${ids.length} new AI answers.`, 'Review', 'Show Decisions')
      .then(pick => {
        if (pick === 'Review') vscode.commands.executeCommand('coderoof.reviewQueue');
        if (pick === 'Show Decisions') vscode.commands.executeCommand('coderoof.ledger.focus');
      });
    return;
  }

  const t = ledger.get(ids[0]);
  if (!t) return;
  vscode.window
    .showInformationMessage(
      `CodeRoof saved — You: "${preview(t.prompt, 60)}" → AI: "${preview(t.answer, 90)}"`,
      '✓ Agree', '✗ Reject', 'View')
    .then(pick => {
      if (!pick) return;
      if (pick === 'View') {
        vscode.window.showTextDocument(turnUri(t.id), { preview: true });
        return;
      }
      // Skip if the turn was deleted meanwhile.
      const now = ledger.get(t.id);
      if (!now) return;
      // Decision + text box (note and/or reply to the AI chat).
      decide(ledger, now, pick === '✓ Agree' ? 'AGREED' : 'DISAGREED', log, true);
    });
}
