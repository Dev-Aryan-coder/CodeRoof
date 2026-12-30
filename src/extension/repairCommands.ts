// "And now?": the ready message for the AI chat, and the suggested code next to the real file. Neither changes a file.

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { ProjectTools } from '../core/verify/tools';
import { applyChange, repairPrompt } from '../core/verify/repair';
import { Busy, stillWorking } from '../core/verify/context';
import { LedgerService } from './ledgerService';
import { sendToChat } from './reply';
import { TurnItem } from './ui/ledgerTree';

const SCHEME = 'coderoof-suggestion';
const clock = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '');

/** The AI is still at work on this answer: say so first. True = go on. */
export async function checkAnyway(l: LedgerService, id: string): Promise<boolean> {
  const t = l.get(id);
  let busy: Busy | null = null;
  try { busy = t ? stillWorking(l.root, t, l.transcriptPath(t.sessionId)) : null; } catch { /* the chat log cannot be read: check as always */ }
  if (!busy) return true;
  const long = busy.why === 'command' && !!busy.since && Date.now() - Date.parse(busy.since) > 5 * 60_000;
  const text = busy.why === 'writing' ? 'The AI is still writing this answer. What you check now may change in a moment.'
    : `The AI is not finished: one of its commands is still running since ${clock(busy.since)}.${long ? ' That is long, perhaps it hangs. Look at the chat, and stop it there.' : ' What you check now may change in a moment.'}`;
  return (await vscode.window.showWarningMessage(`CodeRoof: ${text}`, 'Check Anyway', 'Wait')) === 'Check Anyway';
}

export function registerRepairCommands(context: vscode.ExtensionContext, ledger: () => LedgerService | undefined, log: (m: string) => void): void {
  const texts = new Map<string, string>();
  const pickTurn = (arg: unknown, fits: (id: string) => boolean) => {
    const l = ledger(), id = arg instanceof TurnItem ? arg.turn.id : typeof arg === 'string' ? arg : l?.turns().filter(t => fits(t.id)).sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0]?.id;
    return l && id ? { l, t: l.get(id) } : null;
  };
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, { provideTextDocumentContent: u => texts.get(u.query) ?? '' }),

    vscode.commands.registerCommand('coderoof.copyRepair', async (arg?: unknown) => {
      const x = pickTurn(arg, id => !!repairPrompt(ledger()!.get(id)!)), p = x?.t && repairPrompt(x.t);
      if (!p) { void vscode.window.showInformationMessage('CodeRoof: nothing to repair here. Click Verify or Deep check first.'); return; }
      await sendToChat(p, log);
    }),

    vscode.commands.registerCommand('coderoof.showSuggestion', async (arg?: unknown) => {
      const x = pickTurn(arg, id => !!ledger()!.get(id)?.deep?.problems.some(p => p.change)), list = (x?.t?.deep?.problems ?? []).filter(p => p.change);
      if (!x || !list.length) { void vscode.window.showInformationMessage('CodeRoof: there is no suggested code for this answer. The repair prompt works for every problem.'); return; }
      const pick = list.length === 1 ? { p: list[0] } : await vscode.window.showQuickPick(list.map(p => ({ label: p.title, description: `${p.change!.file}:${p.change!.line}`, p })), { title: 'CodeRoof: which suggestion?' });
      if (!pick) return;
      const c = pick.p.change!, safe = new ProjectTools(x.l.root).safe(c.file);
      const now = 'why' in safe ? null : fs.readFileSync(safe.abs, 'utf8'), then = now === null ? null : applyChange(now, c);
      if ('why' in safe || then === null) { void vscode.window.showInformationMessage(`CodeRoof: ${c.file} is different by now, so this suggestion does not fit any more. Run the Deep check again.`); return; }
      const key = `${x.t!.id}|${c.file}|${c.line}`;
      if (texts.size > 20) texts.clear();
      texts.set(key, then);
      const right = vscode.Uri.from({ scheme: SCHEME, path: `/${path.basename(c.file)}`, query: key });
      await vscode.commands.executeCommand('vscode.diff', vscode.Uri.file(safe.abs), right, `${path.basename(c.file)}: now ↔ suggestion`, { selection: new vscode.Range(c.line - 1, 0, c.line - 1, 0) });
      void vscode.window.showInformationMessage('CodeRoof: left is your file, right is the suggestion of an AI. Nobody has tested it, and nothing was changed.', 'Copy New Code', 'Copy Repair Prompt').then(async b => {
        if (b === 'Copy New Code') { await vscode.env.clipboard.writeText(c.new); void vscode.window.showInformationMessage(`CodeRoof: copied. It replaces ${c.old.split('\n').length} line(s) from line ${c.line} in ${c.file}.`); }
        if (b === 'Copy Repair Prompt') await vscode.commands.executeCommand('coderoof.copyRepair', x.t!.id);
      });
    }),
  );
}
