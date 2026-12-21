// The text box shown after Agree / Reject: saves a note on the turn AND/OR sends the text to the AI chat.

import * as vscode from 'vscode';
import { preview } from '../core/ledgerOps';
import { Turn, TurnStatus } from '../core/types';
import { LedgerService } from './ledgerService';
import { STATUS_LABEL, STATUS_SYMBOL } from './ui/present';

export type ReplyAction = 'both' | 'note' | 'chat';

/**
 * Antigravity has an internal `antigravity.sendPromptToAgentPanel` command, but live testing (2026-12-21) showed it
 * runs without error and the message never reaches the chat. So we use the reliable path instead:
 * copy the reply + focus the chat input; the user presses Ctrl+V, Enter.
 */
const FOCUS_CHAT_COMMAND = 'antigravity.toggleChatFocus';

export function replyAction(): ReplyAction {
  return vscode.workspace.getConfiguration('coderoof').get<ReplyAction>('replyAction', 'both');
}

const HINT: Record<ReplyAction, string> = {
  both: 'Enter = save as note + copy as your next chat message (then Ctrl+V, Enter in the chat) · Esc = skip',
  note: 'Enter = save as note · Esc = skip',
  chat: 'Enter = copy as your next chat message (then Ctrl+V, Enter in the chat) · Esc = skip',
};

/** Shows the text box. Returns the trimmed text, or undefined if skipped/empty. */
export async function askReply(turn: Turn, status: TurnStatus): Promise<string | undefined> {
  const text = await vscode.window.showInputBox({
    title: `CodeRoof: ${STATUS_SYMBOL[status]} ${STATUS_LABEL[status]} — "${preview(turn.prompt, 50)}"`,
    prompt: HINT[replyAction()],
    placeHolder: status === 'DISAGREED'
      ? 'e.g. No — use StringBuilder instead'
      : 'e.g. Good, now add input validation',
    ignoreFocusOut: true,
  });
  const t = text?.trim();
  return t ? t : undefined;
}

/** Puts the reply on the clipboard and moves the cursor to the chat input, ready for Ctrl+V → Enter. */
export async function sendToChat(text: string, log: (m: string) => void): Promise<void> {
  await vscode.env.clipboard.writeText(text);
  try {
    await vscode.commands.executeCommand(FOCUS_CHAT_COMMAND);
  } catch {
    // Not Antigravity, or the command changed — the user can click the chat box themselves.
  }
  log(`Reply copied for chat: ${preview(text, 60)}`);
  vscode.window.setStatusBarMessage('CodeRoof: reply copied — press Ctrl+V then Enter in the chat', 10000);
  vscode.window.showInformationMessage('CodeRoof: your reply is copied. In the chat box press Ctrl+V, then Enter.');
}

/** Applies the reply according to the `coderoof.replyAction` setting. */
export async function applyReply(ledger: LedgerService, turn: Turn, text: string, log: (m: string) => void) {
  const action = replyAction();
  if (action === 'note' || action === 'both') ledger.setNote(turn.id, text);
  if (action === 'chat' || action === 'both') await sendToChat(text, log);
}

/** Mark + optional reply box — used by the popup, shortcuts, sidebar buttons and review queue. */
export async function decide(
  ledger: LedgerService, turn: Turn, status: TurnStatus, log: (m: string) => void, withTextBox: boolean,
) {
  // Decision first: it counts even if the text box is skipped.
  ledger.setStatus(turn.id, status);
  log(`${STATUS_LABEL[status]}: ${preview(turn.prompt, 60)}`);
  // Only a rejection needs a reply ("what's wrong / what should the AI do instead"). Agree and Open finish in one click.
  if (!withTextBox || status !== 'DISAGREED') return;
  const text = await askReply(turn, status);
  if (text && ledger.get(turn.id)) await applyReply(ledger, turn, text, log);
}
