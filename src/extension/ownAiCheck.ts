// What CodeRoof cannot check goes to the user's own Antigravity AI, in the background. One answer at a time.
// Only after a clear yes for this project. It reads text that we give it and cannot change anything (core/verify/ownAi.ts).

import * as vscode from 'vscode';
import { summarize, verifyAnswer } from '../core/verify';
import { allowSend, consentText, logSent, maySend } from '../core/verify/consent';
import { CHECKS_A_DAY, countOwnAi, ownAi, stopOwnAi } from '../core/verify/ownAi';
import { sumUp } from '../core/verify/label';
import { ClaimResult } from '../core/verify/types';
import { openTracer } from '../core/telemetry';
import { LedgerService } from './ledgerService';
import { turnUri } from './turnViewer';

interface Job { l: LedgerService; id: string; before?: readonly ClaimResult[]; tries: number }

/** Test runs need a permission and "nothing else was changed" needs no reader. */
export const openPoints = (r: readonly ClaimResult[]) => r.filter(x => x.verdict === 'unknown' && !x.yours && !['tests', 'untouched', 'only'].includes(x.claim.kind)).length;

export class OwnAiCheck implements vscode.Disposable {
  private readonly queue: Job[] = [];
  private busy = false;
  private closed = false;
  constructor(private readonly log: (m: string) => void, private readonly distDir: string) {}

  /** Asks once for each project. Returns what was chosen, or undefined when the question was closed. */
  async ask(l: LedgerService, open = 0): Promise<'off' | 'verify' | 'always' | undefined> {
    const ai = ownAi();
    if (!ai) { void vscode.window.showWarningMessage('CodeRoof: the command line program of Antigravity (`agy`) was not found on this computer.'); return undefined; }
    const pick = await vscode.window.showInformationMessage(open ? `${open} ${open === 1 ? 'point needs' : 'points need'} somebody who reads the code. Shall your own Antigravity AI do it?` : 'Shall your own Antigravity AI read the code for points that CodeRoof cannot decide alone?', { modal: true, detail: consentText(ai) }, 'After Verify', 'After every answer that changed files', 'No');
    if (!pick) return undefined;
    const mode = pick === 'After Verify' ? 'verify' : pick === 'No' ? 'off' : 'always';
    if (mode !== 'off') allowSend(l.root, ai);
    l.setOwnAi(mode);
    this.log(`Background check with Antigravity: ${mode}.`);
    return mode;
  }

  /** New answers from the chat. Only those that changed files, and only if the user wants it for every answer. */
  captured(l: LedgerService, ids: readonly string[]): void {
    if (l.ownAi !== 'always') return;
    for (const id of ids) { const t = l.get(id); if (t && !t.kind && t.wrote?.length) this.add(l, id); }
  }

  add(l: LedgerService, id: string, before?: readonly ClaimResult[], tries = 0): void {
    if (this.closed || this.queue.some(j => j.id === id)) return;
    this.queue.push({ l, id, before, tries });
    void this.run();
  }

  private async run(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try { for (let j = this.queue.shift(); j && !this.closed; j = this.queue.shift()) await this.one(j); } finally { this.busy = false; }
  }

  private async one({ l, id, before, tries }: Job): Promise<void> {
    const ai = ownAi(), turn = l.get(id);
    if (!ai || !turn || !l.ownAi || l.ownAi === 'off' || !maySend(l.root, ai)) return;
    if (countOwnAi(l.root) >= CHECKS_A_DAY) { this.log(`Background check: ${CHECKS_A_DAY} checks today, that is enough. It goes on tomorrow.`); return; }
    countOwnAi(l.root, true);
    const status = vscode.window.setStatusBarMessage('$(sync~spin) CodeRoof: your Antigravity AI is reading the code…'), answer = turn.answer, was = before ? before.filter(r => r.verdict !== 'unknown' || r.lean).length : 0;
    try {
      const { tracer, note } = openTracer(l.root, this.distDir);
      if (note) this.log(note);
      const run = await verifyAnswer(l.root, turn, { ai, tracer, before, turns: l.turns(), files: l.answerFiles(id), earlier: l.earlierFiles(id), onSend: s => logSent(l.root, s) });
      await tracer.finish();
      if (this.closed) return;
      const now = l.get(id);
      if (!now) return; // deleted meanwhile
      // The AI went on writing: this result belongs to an older text.
      if (now.answer !== answer) { if (tries < 1) this.add(l, id, undefined, tries + 1); return; }
      if (run.stopped) this.log(`Background check stopped: ${run.stopped}`);
      const v = summarize(run), more = v.results.filter(r => r.verdict !== 'unknown' || r.lean).length - was;
      this.log(`Background check: ${sumUp(v.results)} (${run.aiRequests} questions, ${Math.round(run.ms / 1000)} seconds)`);
      if (!run.results.length || (before && more <= 0)) { if (before) vscode.window.setStatusBarMessage(run.stopped ? `CodeRoof: ${run.stopped}` : 'CodeRoof: your Antigravity AI found no more proof', 10_000); return; }
      l.setVerification(id, v);
      const news = `CodeRoof: your Antigravity AI ${before ? `has an answer for ${more} more ${more === 1 ? 'point' : 'points'}` : 'checked an answer'}. ${sumUp(v.results)}.`;
      if (v.wrong) void vscode.window.showWarningMessage(news, 'Show').then(p => { if (p) void vscode.window.showTextDocument(turnUri(id), { preview: true }); });
      else vscode.window.setStatusBarMessage(`$(check) ${news}`, 15_000);
    } catch (e) { this.log(`Background check failed: ${e instanceof Error ? e.message : String(e)}`); } finally { status.dispose(); }
  }

  dispose(): void { this.closed = true; this.queue.length = 0; stopOwnAi(); }
}
