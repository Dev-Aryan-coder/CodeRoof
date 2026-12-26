// "CodeRoof: Verify Answer" — are the claims of an AI answer true in this project?
// Asks before anything is sent to an AI and before the project's tests are started. Never changes a status by itself.

import * as vscode from 'vscode';
import { Turn, TurnStatus } from '../core/types';
import { summarize, verifyAnswer } from '../core/verify';
import { AiConfig, GROQ, aiFromEnv, hostOf } from '../core/verify/ai';
import { allowSend, consentText, logSent, maySend } from '../core/verify/consent';
import { openTracer } from '../core/telemetry';
import { LedgerService } from './ledgerService';
import { TurnItem } from './ui/ledgerTree';
import { turnUri } from './turnViewer';

const KEY = 'coderoof.verify.groqKey';

export function registerVerifyCommands(context: vscode.ExtensionContext, ledger: () => LedgerService | undefined, log: (m: string) => void, distDir: string): void {
  let busy = false;

  async function chooseAi(root: string): Promise<AiConfig | null> {
    const saved = await context.secrets.get(KEY);
    const ai = aiFromEnv() ?? (saved ? { ...GROQ, apiKey: saved } : null);
    if (!ai || maySend(root, ai)) return ai;
    const pick = await vscode.window.showWarningMessage('CodeRoof Verifier: use AI for this project?', { modal: true, detail: consentText(ai) }, 'Allow for this project', 'Check without AI');
    if (pick === 'Allow for this project') { allowSend(root, ai); return ai; }
    if (pick === 'Check without AI') return null;
    throw new vscode.CancellationError();
  }

  async function verify(arg?: unknown): Promise<void> {
    const l = ledger();
    if (!l) { void vscode.window.showWarningMessage('CodeRoof: project not connected.'); return; }
    const id = arg instanceof TurnItem ? arg.turn.id : typeof arg === 'string' ? arg : undefined;
    const turn: Turn | undefined = id ? l.get(id) : l.latest();
    if (!turn) { void vscode.window.showInformationMessage('CodeRoof: no AI answers recorded yet.'); return; }
    if (busy) { void vscode.window.showInformationMessage('CodeRoof is already checking an answer.'); return; }
    busy = true;
    try {
      const ai = await chooseAi(l.root);
      const { tracer, note } = openTracer(l.root, distDir);
      if (note) log(note);
      const run = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: ai ? `CodeRoof is checking the answer with ${hostOf(ai)}…` : 'CodeRoof is checking the answer…' }, () => verifyAnswer(l.root, turn, {
        ai, tracer, turns: l.turns(), onSend: s => logSent(l.root, s),
        approveTests: async cmd => (await vscode.window.showWarningMessage('The answer says that tests pass. Run them now?', { modal: true, detail: `${cmd}\n\nin ${l.root}\n\nThis starts code of this project.` }, 'Run tests')) === 'Run tests',
      }));
      await tracer.finish();
      const v = summarize(run);
      l.setVerification(turn.id, v);
      log(`Verified: ${v.supported} supported, ${v.wrong} wrong, ${v.unknown} cannot check${run.stopped ? ` (AI stopped: ${run.stopped})` : ''}`);
      await vscode.window.showTextDocument(turnUri(turn.id), { preview: true });
      if (!run.results.length) { void vscode.window.showInformationMessage('CodeRoof: nothing to check. This answer does not say that something was done in your project.'); return; }
      const text = `CodeRoof: ${v.wrong} wrong, ${v.supported} supported, ${v.unknown} cannot check. Your decision?`;
      // Not awaited: the message may stay open while the user reads.
      void (v.wrong ? vscode.window.showWarningMessage(text, 'Agree', 'Disagree') : vscode.window.showInformationMessage(text, 'Agree', 'Disagree')).then(p => {
        const status = p && ({ Agree: 'AGREED', Disagree: 'DISAGREED' } as Record<string, TurnStatus>)[p];
        if (status && ledger() === l && l.get(turn.id)) l.setStatus(turn.id, status);
      });
    } catch (e) {
      if (e instanceof vscode.CancellationError) return;
      log(`Verify failed: ${e instanceof Error ? e.message : String(e)}`);
      void vscode.window.showErrorMessage('CodeRoof could not check this answer. See "CodeRoof: Show Logs".');
    } finally { busy = false; }
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('coderoof.verifyAnswer', verify),
    vscode.commands.registerCommand('coderoof.setVerifyKey', async () => {
      const key = await vscode.window.showInputBox({ title: 'CodeRoof Verifier: your own Groq key', prompt: 'Kept in the secret store of the editor, never in a file. Leave it empty to remove the key.', password: true, ignoreFocusOut: true });
      if (key === undefined) return;
      if (key.trim()) await context.secrets.store(KEY, key.trim()); else await context.secrets.delete(KEY);
      void vscode.window.showInformationMessage(key.trim() ? 'CodeRoof: key saved. You are asked once for each project before anything is sent.' : 'CodeRoof: key removed. Answers are checked without AI.');
    }),
  );
}
