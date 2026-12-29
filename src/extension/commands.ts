// Manual control commands — all run locally, 0 AI tokens.

import * as vscode from 'vscode';
import { olderCodeAnswerIds } from '../core/dashboard';
import { preview, reviewQueue } from '../core/ledgerOps';
import { Turn, TurnStatus } from '../core/types';
import { LedgerService } from './ledgerService';
import { decide } from './reply';
import { TurnItem } from './ui/ledgerTree';
import { STATUS_LABEL, STATUS_SYMBOL, relativeTime } from './ui/present';
import { turnUri } from './turnViewer';

export interface CommandDeps {
  ledger: () => LedgerService | undefined;
  log: (msg: string) => void;
}

function requireLedger(deps: CommandDeps): LedgerService | undefined {
  const l = deps.ledger();
  if (!l) {
    vscode.window.showWarningMessage('CodeRoof: project not connected.', 'Connect Project')
      .then(p => { if (p) vscode.commands.executeCommand('coderoof.connect'); });
  }
  return l;
}

/** Target = the clicked sidebar item, or the most recent turn. */
function targetTurn(l: LedgerService, arg?: unknown): Turn | undefined {
  if (arg instanceof TurnItem) return l.get(arg.turn.id);
  if (typeof arg === 'string' && l.get(arg)) return l.get(arg); // from the dashboard
  const t = l.latest();
  if (!t) vscode.window.showInformationMessage('CodeRoof: no AI answers recorded yet.');
  return t;
}

/** Shortcuts / sidebar / review queue: show the text box only if the user turned it on (keeps them 1-keystroke fast). */
const textBoxForShortcuts = () => vscode.workspace.getConfiguration('coderoof').get<boolean>('askForNote', false);

async function mark(deps: CommandDeps, status: TurnStatus, arg?: unknown) {
  const l = requireLedger(deps);
  if (!l) return;
  const t = targetTurn(l, arg);
  if (!t) return;
  vscode.window.setStatusBarMessage(`CodeRoof: ${STATUS_SYMBOL[status]} ${STATUS_LABEL[status]} — ${preview(t.prompt, 50)}`, 4000);
  await decide(l, t, status, deps.log, textBoxForShortcuts());
}

async function runReviewQueue(deps: CommandDeps) {
  const l = requireLedger(deps);
  if (!l) return;

  // Loop so you can review several answers in a row.
  for (;;) {
    // "Does this replace an older decision?" first — one click each, then the normal review queue.
    const replaces = l.turns().filter(t => t.supersedeSuggestion && l.get(t.supersedeSuggestion));
    if (replaces.length) {
      const t = replaces[0];
      const old = l.get(t.supersedeSuggestion!)!;
      const pick = await vscode.window.showQuickPick(
        [
          { label: '$(history) Yes — the new answer replaces the old one', value: 'yes' },
          { label: '$(add) No — keep both', value: 'no' },
          { label: '$(eye) View both answers', value: 'view' },
        ],
        {
          title: `Replace an earlier decision? (${replaces.length})`,
          placeHolder: `New: "${preview(t.prompt, 60)}"  →  replaces old: "${preview(old.prompt, 60)}"?`,
        },
      );
      if (!pick) return;
      if (pick.value === 'view') {
        await vscode.window.showTextDocument(turnUri(old.id), { preview: false });
        await vscode.window.showTextDocument(turnUri(t.id), { preview: false, viewColumn: vscode.ViewColumn.Beside });
        return;
      }
      if (pick.value === 'yes') {
        l.acceptSupersede(t.id);
        deps.log(`Replaced: "${preview(old.prompt, 50)}" by "${preview(t.prompt, 50)}"`);
      } else l.keepBoth(t.id);
      continue;
    }
    // Older copies of a re-asked code answer don't need a decision — the newest one does.
    const older = olderCodeAnswerIds(l.turns());
    const queue = reviewQueue(l.turns()).filter(t => !older.has(t.id));
    if (queue.length === 0) {
      vscode.window.showInformationMessage('CodeRoof: nothing to review — every answer has a decision.');
      return;
    }
    const picked = await vscode.window.showQuickPick(
      queue.map(t => ({
        label: `${STATUS_SYMBOL[t.status]} ${preview(t.prompt, 70)}`,
        description: relativeTime(t.timestamp),
        detail: preview(t.answer, 140),
        turn: t,
      })),
      { title: `CodeRoof Review Queue (${queue.length})`, placeHolder: 'Pick an answer to decide on', matchOnDetail: true },
    );
    if (!picked) return;

    const action = await vscode.window.showQuickPick(
      [
        { label: '$(pass) Agree', status: 'AGREED' as TurnStatus },
        { label: '$(error) Reject / Disagree', status: 'DISAGREED' as TurnStatus },
        { label: '$(circle-outline) Keep Open', status: 'OPEN' as TurnStatus },
        { label: '$(eye) View full answer', status: undefined },
      ],
      { title: preview(picked.turn.prompt, 80), placeHolder: preview(picked.turn.answer, 120) },
    );
    if (!action) continue;
    if (!action.status) {
      await vscode.window.showTextDocument(turnUri(picked.turn.id), { preview: true });
      return;
    }
    await decide(l, picked.turn, action.status, deps.log, textBoxForShortcuts());
  }
}

export function registerCommands(context: vscode.ExtensionContext, deps: CommandDeps) {
  const reg = (id: string, fn: (...a: unknown[]) => unknown) =>
    context.subscriptions.push(vscode.commands.registerCommand(id, fn));

  reg('coderoof.agree', arg => mark(deps, 'AGREED', arg));
  reg('coderoof.reject', arg => mark(deps, 'DISAGREED', arg));
  reg('coderoof.markOpen', arg => mark(deps, 'OPEN', arg));
  // Always opens the reply text box, regardless of the askForNote setting.
  reg('coderoof.rejectAndReply', async arg => {
    const l = requireLedger(deps);
    const t = l && targetTurn(l, arg);
    if (t) await decide(l!, t, 'DISAGREED', deps.log, true);
  });
  reg('coderoof.reviewQueue', () => runReviewQueue(deps));

  reg('coderoof.setTopic', async arg => {
    const l = requireLedger(deps);
    const t = l && targetTurn(l, arg);
    if (!t) return;
    const value = await vscode.window.showInputBox({
      title: `CodeRoof: topic for "${preview(t.prompt, 50)}"`,
      value: t.topic ?? '',
      prompt: 'A few words, e.g. "database" or "login page". Answers with the same topic can replace each other. Empty = no topic.',
    });
    if (value === undefined) return;
    const topic = l!.setTopic(t.id, value);
    vscode.window.setStatusBarMessage(`CodeRoof: topic ${topic ? `→ ${topic}` : 'cleared'}`, 3000);
  });

  reg('coderoof.viewTurn', async arg => {
    const l = requireLedger(deps);
    const t = l && targetTurn(l, arg);
    if (t) await vscode.window.showTextDocument(turnUri(t.id), { preview: true });
  });

  reg('coderoof.copyAnswer', async arg => {
    const l = requireLedger(deps);
    const t = l && targetTurn(l, arg);
    if (!t) return;
    await vscode.env.clipboard.writeText(t.answer);
    vscode.window.setStatusBarMessage('CodeRoof: answer copied', 3000);
  });

  reg('coderoof.editNote', async arg => {
    const l = requireLedger(deps);
    const t = l && targetTurn(l, arg);
    if (!t) return;
    const note = await vscode.window.showInputBox({ title: 'CodeRoof: note', value: t.note ?? '', prompt: 'Empty to remove the note' });
    if (note !== undefined) l!.setNote(t.id, note);
  });

  reg('coderoof.deleteTurn', async arg => {
    const l = requireLedger(deps);
    const t = l && targetTurn(l, arg);
    if (!t) return;
    const ok = await vscode.window.showWarningMessage(
      `Delete this turn from CodeRoof?\n\n"${preview(t.prompt, 80)}"`,
      { modal: true, detail: 'It is removed from the ledger and reports. Your Antigravity chat is not changed.' },
      'Delete');
    if (ok === 'Delete') l!.delete(t.id);
  });

  reg('coderoof.toggleAutoCheck', async () => {
    const l = requireLedger(deps);
    if (!l) return;
    if (l.autoCheck) { l.setAutoCheck(false); deps.log('Check by itself: off.'); vscode.window.setStatusBarMessage('CodeRoof: answers are not checked by themselves any more', 4000); return; }
    await askAutoCheck(l, deps.log);
  });

  reg('coderoof.toggleRecording', () => {
    const l = requireLedger(deps);
    if (!l) return;
    const on = !l.recording;
    l.setRecording(on);
    deps.log(on ? 'Recording resumed.' : 'Recording paused.');
    vscode.window.setStatusBarMessage(on ? 'CodeRoof: recording resumed' : 'CodeRoof: recording paused', 3000);
  });
}

/** Asks once. The question says what it costs: one more round of the editor's own AI. */
export async function askAutoCheck(l: LedgerService, log: (m: string) => void): Promise<void> {
  const pick = await vscode.window.showInformationMessage('CodeRoof: check every answer by itself?', {
    modal: true,
    detail: 'When the AI is done, CodeRoof compares its answer with your files, on this computer and without any AI.\n\nIf a sentence is clearly not true, it goes back to the AI once, so that it does the work or corrects itself. That uses one more round of your editor\'s AI quota. It never happens twice for the same question.\n\nYou can switch it off at any time in the CodeRoof menu.',
  }, 'Switch on', 'No');
  if (!pick) return; // closed: ask another time
  l.setAutoCheck(pick === 'Switch on');
  log(`Check by itself: ${pick === 'Switch on' ? 'on' : 'off'}.`);
}
