// "CodeRoof: Verify Answer" — are the claims of an AI answer true in this project?
// Asks before anything is sent to an AI and before the project's tests are started. Never changes a status by itself.

import * as vscode from 'vscode';
import { Turn, TurnStatus } from '../core/types';
import { summarize, verifyAnswer } from '../core/verify';
import { AiConfig, hostOf } from '../core/verify/ai';
import { allowSend, consentText, logSent, maySend } from '../core/verify/consent';
import { openTracer } from '../core/telemetry';
import { askAutoCheck } from './commands';
import { LedgerService } from './ledgerService';
import { KEYS, keyAi } from './myAi';
import { conflictLine, foundLine, sumUp } from '../core/verify/label';
import { repairPrompt } from '../core/verify/repair';
import { checkAnyway } from './repairCommands';
import { openPoints, OwnAiCheck } from './ownAiCheck';
import { findAgy } from '../core/verify/ownAi';
import { TurnItem } from './ui/ledgerTree';
import { turnUri } from './turnViewer';

export function registerVerifyCommands(context: vscode.ExtensionContext, ledger: () => LedgerService | undefined, log: (m: string) => void, distDir: string, own: OwnAiCheck): void {
  let busy = false;

  async function chooseAi(root: string): Promise<AiConfig | null> {
    const ai = await keyAi(context);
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
      if (!(await checkAnyway(l, turn.id))) return;
      const ai = await chooseAi(l.root);
      const { tracer, note } = openTracer(l.root, distDir);
      if (note) log(note);
      const run = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: ai ? `CodeRoof is checking the answer with ${hostOf(ai)}…` : 'CodeRoof is checking the answer…' }, () => verifyAnswer(l.root, turn, {
        ai, tracer, turns: l.turns(), files: l.answerFiles(turn.id), earlier: l.earlierFiles(turn.id), onSend: s => logSent(l.root, s),
        approveTests: async cmd => (await vscode.window.showWarningMessage('The answer says that tests pass. Run them now?', { modal: true, detail: `${cmd}\n\nin ${l.root}\n\nThis starts code of this project.` }, 'Run tests')) === 'Run tests',
      }));
      await tracer.finish();
      const v = summarize(run);
      l.setVerification(turn.id, v);
      log(`Verified: ${sumUp(v.results)}${foundLine(v.found)}${conflictLine(v.conflicts)}${run.stopped ? ` (AI stopped: ${run.stopped})` : ''}`);
      await vscode.window.showTextDocument(turnUri(turn.id), { preview: true });
      if (!run.results.length) {
        if (v.found) void vscode.window.showWarningMessage(`CodeRoof: this answer does not say what was done, but there ${v.found.length === 1 ? 'is 1 place' : `are ${v.found.length} places`} in the new code to look at.`, 'Copy Repair Prompt').then(p => { if (p) void vscode.commands.executeCommand('coderoof.copyRepair', turn.id); });
        else void vscode.window.showInformationMessage('CodeRoof: nothing to check. This answer does not say that something was done in your project.');
        return;
      }
      let asked = false;
      if (l.autoCheck === undefined && run.results.some(r => r.verdict === 'wrong' && r.by === 'program')) { asked = true; await askAutoCheck(l, log); } // the best moment to offer it
      const open = openPoints(run.results);
      let mode = l.ownAi;
      if (open && mode === undefined && !asked && findAgy()) mode = await own.ask(l, open);
      const goesOn = open > 0 && (mode === 'verify' || mode === 'always');
      if (goesOn) { // the question "Your decision?" comes with the last result
        l.setVerification(turn.id, { ...v, reading: true });
        own.add(l, turn.id, run.results);
        void vscode.window.showInformationMessage(`CodeRoof, first result: ${sumUp(v.results)}${foundLine(v.found)}${conflictLine(v.conflicts)}. Your Antigravity AI is reading the open points now. You get a message when it is finished, usually after 1 to 3 minutes.`);
        return;
      }
      const text = `CodeRoof: ${sumUp(v.results)}${foundLine(v.found)}${conflictLine(v.conflicts)}. Your decision?`, repair = repairPrompt({ verification: v }) ? ['Copy Repair Prompt'] : [];
      // Not awaited: the message may stay open while the user reads.
      void (v.wrong ? vscode.window.showWarningMessage(text, ...repair, 'Agree', 'Disagree') : vscode.window.showInformationMessage(text, ...repair, 'Agree', 'Disagree')).then(p => {
        if (p === 'Copy Repair Prompt') { void vscode.commands.executeCommand('coderoof.copyRepair', turn.id); return; }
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
    vscode.commands.registerCommand('coderoof.ownAi', async () => {
      const l = ledger();
      if (l) await own.ask(l); else void vscode.window.showWarningMessage('CodeRoof: project not connected.');
    }),
    vscode.commands.registerCommand('coderoof.deepCheck', async (arg?: unknown) => {
      const l = ledger();
      if (!l) { void vscode.window.showWarningMessage('CodeRoof: project not connected.'); return; }
      const id = arg instanceof TurnItem ? arg.turn.id : typeof arg === 'string' ? arg : l.latest()?.id;
      if (id) await own.deep(l, id); else void vscode.window.showInformationMessage('CodeRoof: no AI answers recorded yet.');
    }),
    vscode.commands.registerCommand('coderoof.verifyAnswer', verify),
    vscode.commands.registerCommand('coderoof.setVerifyKey', async (onlyKeys?: unknown): Promise<boolean> => {
      const has = { groq: !!(await context.secrets.get(KEYS.groq)), openrouter: !!(await context.secrets.get(KEYS.openrouter)) };
      const pick = await vscode.window.showQuickPick([
        ...(onlyKeys === true ? [] : [{ label: 'My Antigravity AI', description: findAgy() ? 'no key needed' : 'not found on this computer', detail: 'Reads the open points in the background. Uses the limit of your Antigravity account', id: 'own' as const }]),
        { label: 'Groq', description: has.groq ? 'key saved' : 'no key', detail: 'console.groq.com, fast. Free plan: about 100 requests a day for each model', id: 'groq' as const },
        { label: 'OpenRouter', description: has.openrouter ? 'key saved' : 'no key', detail: 'openrouter.ai, many models. Free models: about 50 requests a day', id: 'openrouter' as const },
        ...(has.groq && has.openrouter ? [{ label: 'Which one first?', description: '', detail: 'The other one takes over when the first is used up', id: 'order' as const }] : []),
      ], { title: 'CodeRoof: your own AI', placeHolder: 'Your Antigravity, or your own API key. You can save a key for both services' });
      if (!pick) return false;
      if (pick.id === 'own') { await vscode.commands.executeCommand('coderoof.ownAi'); return false; }
      if (pick.id === 'order') {
        const first = await vscode.window.showQuickPick(['Groq', 'OpenRouter'], { title: 'Which one first?' });
        if (first) await context.globalState.update('coderoof.verify.first', first.toLowerCase());
        return !!first;
      }
      const start = pick.id === 'groq' ? 'gsk_' : 'sk-or-';
      const key = await vscode.window.showInputBox({
        title: `CodeRoof: your own ${pick.label} key`, password: true, ignoreFocusOut: true,
        prompt: 'Kept in the secret store of the editor, never in a file. Leave it empty to remove the key.',
        // A key in the wrong place would be sent to the wrong company.
        validateInput: v => (!v.trim() || v.trim().startsWith(start) ? null : `This does not look like a ${pick.label} key. It starts with ${start}`),
      });
      if (key === undefined) return false;
      if (key.trim()) await context.secrets.store(KEYS[pick.id], key.trim()); else await context.secrets.delete(KEYS[pick.id]);
      void vscode.window.showInformationMessage(key.trim() ? `CodeRoof: ${pick.label} key saved. You are asked before anything is sent.` : `CodeRoof: ${pick.label} key removed.`);
      return !!key.trim();
    }),
  );
}
