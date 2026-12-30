// What CodeRoof cannot check goes to the user's own Antigravity AI, in the background. One answer at a time.
// Only after a clear yes for this project. It reads text that we give it and cannot change anything (core/verify/ownAi.ts).

import * as vscode from 'vscode';
import { summarize, verifyAnswer } from '../core/verify';
import { allowSend, consentText, logSent, maySend } from '../core/verify/consent';
import { earlierTalk, mergeFiles, pieceTalk, wholeWork } from '../core/verify/context';
import { repairPrompt } from '../core/verify/repair';
import { checkAnyway } from './repairCommands';
import { Changes } from '../core/verify/changes';
import { DeepCheck, deepCheck, deepLine } from '../core/verify/deep';
import { CHECKS_A_DAY, countOwnAi, ownAi, OwnAiClient, stopOwnAi } from '../core/verify/ownAi';
import { ProjectTools } from '../core/verify/tools';
import { foundLine, sumUp } from '../core/verify/label';
import { ClaimResult } from '../core/verify/types';
import { openTracer } from '../core/telemetry';
import { Turn, TurnStatus } from '../core/types';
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
    if (l.ownAi !== 'always' || /quick|full/.test(l.autopilot ?? '')) return; // Autopilot does this in a calmer way
    for (const id of ids) { const t = l.get(id); if (t && !t.kind && t.wrote?.length) this.add(l, id); }
  }

  add(l: LedgerService, id: string, before?: readonly ClaimResult[], tries = 0): void {
    if (this.closed || this.queue.some(j => j.id === id)) return;
    this.queue.push({ l, id, before, tries });
    void this.run();
  }

  private readonly thinking = new Set<string>();
  /** "Deep check": the user clicks it for one answer. Runs beside the other checks, one per answer. */
  async deep(l: LedgerService, id: string): Promise<void> {
    const ai = ownAi(), turn = l.get(id);
    if (!turn) return;
    if (this.thinking.size) { void vscode.window.showInformationMessage('CodeRoof is already thinking about an answer. You get a message when it is finished.'); return; }
    if (!ai) { void vscode.window.showWarningMessage('CodeRoof: the deep check needs your own Antigravity AI. Its command line program (`agy`) was not found on this computer.'); return; }
    if (!maySend(l.root, ai)) {
      const pick = await vscode.window.showInformationMessage('Shall your own Antigravity AI think this answer through?', { modal: true, detail: consentText(ai) }, 'Allow for this project');
      if (!pick) return;
      allowSend(l.root, ai);
    }
    if (!(await checkAnyway(l, id))) return;
    if (this.thinking.size) return; // clicked twice while the question was open
    if (countOwnAi(l.root) >= CHECKS_A_DAY) { void vscode.window.showInformationMessage(`CodeRoof: ${CHECKS_A_DAY} checks with your Antigravity AI today. That is enough, it needs some of its limit for your chat.`); return; }
    const was = turn.deep ?? null, show = () => vscode.window.showTextDocument(turnUri(id), { preview: true });
    void vscode.window.showInformationMessage('CodeRoof: your Antigravity AI plays real situations through this code. You get a message when it is finished, usually after 1 to 3 minutes.');
    const d = await this.think(l, id).catch(e => { if (!this.closed) void vscode.window.showWarningMessage(`CodeRoof, deep check: ${e instanceof Error ? e.message : String(e)}`); return null; });
    if (!d || d === was) return;
    const bad = d.problems.some(p => p.serious === 'high') || (!d.agreed && d.wishes.some(w => w.state === 'missing'));
    void (bad ? vscode.window.showWarningMessage : vscode.window.showInformationMessage)(`CodeRoof, deep check: ${deepLine(d)}.`, 'Show', ...(repairPrompt({ deep: d }) ? ['Copy Repair Prompt'] : []), ...(d.problems.some(p => p.change) ? ['Suggested Code'] : [])).then(p => {
      if (p === 'Show') void show();
      if (p === 'Copy Repair Prompt') void vscode.commands.executeCommand('coderoof.copyRepair', id);
      if (p === 'Suggested Code') void vscode.commands.executeCommand('coderoof.showSuggestion', id);
    });
    await show();
  }

  get isThinking(): boolean { return this.thinking.size > 0; }
  /** The work itself, without questions and messages. `piece`: the answers that belong together, when Autopilot has found them. Null: not kept. Throws when the AI cannot help. */
  async think(l: LedgerService, id: string, piece?: readonly Turn[]): Promise<DeepCheck | null> {
    const ai = ownAi(), turn = l.get(id);
    if (!ai || !turn || this.thinking.size) return null;
    countOwnAi(l.root, true);
    const was = turn.deep ?? null, answer = turn.answer;
    this.thinking.add(id);
    l.setDeep(id, { at: new Date().toISOString(), reading: true, wishes: [], before: [], problems: [], small: [], dropped: 0, more: 0, files: [], questions: 0, seconds: 0 });
    const status = vscode.window.setStatusBarMessage('$(sync~spin) CodeRoof: your Antigravity AI is thinking it through…');
    let result = was;
    try {
      const { tracer, note } = openTracer(l.root, this.distDir);
      if (note) this.log(note);
      const own = wholeWork(turn, l.turns()), several = piece && pieceTalk(piece, l.turns()), all = several ? [...piece] : own.turns, first = all[0], files = mergeFiles(all.map(t => l.answerFiles(t.id)));
      const whole = { ...turn, wrote: [...new Set(all.flatMap(t => t.wrote ?? []))] };
      const tools = new ProjectTools(l.root, files ? new Changes(files, Date.parse(first.timestamp), false, l.earlierFiles(first.id)) : null), span = tracer.start('coderoof.deep', 'AGENT');
      const d = await deepCheck(whole, tools, new OwnAiClient(ai, Date.now() + 460_000, s => logSent(l.root, s)), several ?? earlierTalk(turn, l.turns()), all.length, async (name, kind, fn) => { const s = span.child(name, kind); try { const { value, info } = await fn((i, o) => s.content(i, o)); s.set(info); return value; } finally { s.end(); } });
      span.set({ wishes: d.wishes.length, problems: d.problems.length, dropped: d.dropped }); span.end();
      await tracer.finish();
      if (this.closed) return null;
      if (l.get(id)?.answer !== answer) { this.log('Deep check: the answer changed meanwhile, the result was not kept.'); return null; }
      result = piece ? { ...d, auto: true } : d;
      this.log(`Deep check: ${deepLine(d)} (${d.questions} questions, ${d.seconds} seconds, ${d.dropped} thrown away)`);
      return result;
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      this.log(`Deep check failed: ${why}`);
      throw e;
    } finally { this.thinking.delete(id); status.dispose(); if (l.get(id)) l.setDeep(id, result); }
  }

  private async run(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try { for (let j = this.queue.shift(); j && !this.closed; j = this.queue.shift()) await this.one(j); } finally { this.busy = false; }
  }

  private async one(job: Job): Promise<void> {
    try { await this.read(job); } finally {
      // Whatever happened: nobody reads any more, so the page must not say so.
      const v = job.l.get(job.id)?.verification;
      if (v?.reading && !this.queue.some(j => j.id === job.id)) job.l.setVerification(job.id, { ...v, reading: false });
    }
  }

  private async read({ l, id, before, tries }: Job): Promise<void> {
    const ai = ownAi(), turn = l.get(id);
    if (!ai || !turn || !l.ownAi || l.ownAi === 'off' || !maySend(l.root, ai)) return;
    if (countOwnAi(l.root) >= CHECKS_A_DAY) { this.log(`Background check: ${CHECKS_A_DAY} checks today, that is enough. It goes on tomorrow.`); return; }
    countOwnAi(l.root, true);
    const status = vscode.window.setStatusBarMessage('$(sync~spin) CodeRoof: your Antigravity AI is reading the code…'), answer = turn.answer, known = (r: readonly { verdict: string; lean?: string }[]) => r.reduce((n, x) => n + (x.verdict !== 'unknown' ? 2 : x.lean ? 1 : 0), 0);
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
      const v = summarize(run);
      if (before && now.verification?.found) v.found = now.verification.found; // the second round looks only at the open points
      const better = known(v.results) > known(before ?? []); // "probably true" that became "true" counts too
      this.log(`Background check: ${sumUp(v.results)} (${run.aiRequests} questions, ${Math.round(run.ms / 1000)} seconds)`);
      if ((!run.results.length && !v.found?.length) || (before && !better)) { if (before) void vscode.window.showInformationMessage(run.stopped ? `CodeRoof: ${run.stopped} The first result stays.` : 'CodeRoof: your Antigravity AI is finished. It found no more proof, so the first result stays.'); return; }
      l.setVerification(id, v);
      const news = `CodeRoof: your Antigravity AI ${before ? 'is finished' : 'checked an answer'}. ${sumUp(v.results)}${foundLine(v.found)}.`;
      const show = () => vscode.window.showTextDocument(turnUri(id), { preview: true });
      if (before) { // the user clicked "Verify" and waits for this
        const say = v.wrong ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
        void say(`${news} Your decision?`, 'Show', ...(repairPrompt({ verification: v }) ? ['Copy Repair Prompt'] : []), 'Agree', 'Disagree').then(p => {
          if (p === 'Copy Repair Prompt') { void vscode.commands.executeCommand('coderoof.copyRepair', id); return; }
          if (p === 'Show') { void show(); return; }
          const status = p && ({ Agree: 'AGREED', Disagree: 'DISAGREED' } as Record<string, TurnStatus>)[p];
          if (status && !this.closed && l.get(id)) l.setStatus(id, status);
        });
      } else if (v.wrong || v.found?.length) void vscode.window.showWarningMessage(news, 'Show').then(p => { if (p) void show(); });
      else vscode.window.setStatusBarMessage(`$(check) ${news}`, 15_000);
    } catch (e) { this.log(`Background check failed: ${e instanceof Error ? e.message : String(e)}`); } finally { status.dispose(); }
  }

  dispose(): void { this.closed = true; this.queue.length = 0; stopOwnAi(); }
}
