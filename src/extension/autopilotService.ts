// Autopilot in the editor: looks every few seconds what is there to do (core/autopilot.ts decides), does it silently,
// and speaks up only when something is serious.

import * as fs from 'fs';
import * as vscode from 'vscode';
import { AUTO, AutoState, Kind, learn, plan, Piece, readAuto, riskOf, silent, writeAuto } from '../core/autopilot';
import { preview } from '../core/ledgerOps';
import { coderoofPaths } from '../core/paths';
import { Turn } from '../core/types';
import { summarize, verifyAnswer } from '../core/verify';
import { allowSend, consentText, maySend } from '../core/verify/consent';
import { mergeFiles, newQuestion, stillWorking } from '../core/verify/context';
import { CHECKS_A_DAY, countOwnAi, ownAi } from '../core/verify/ownAi';
import { repairPrompt } from '../core/verify/repair';
import { LedgerService } from './ledgerService';
import { OwnAiCheck } from './ownAiCheck';
import { turnUri } from './turnViewer';

const TICK_MS = 15_000;
/** Half-finished code that makes "Done!" untrue. The rest stands in the dashboard only. */
const HARD = /cut off|not implemented|only pretends/;
const on = (l: LedgerService | undefined) => l?.autopilot === 'quick' || l?.autopilot === 'full';

export class Autopilot implements vscode.Disposable {
  private ledger?: LedgerService;
  private timer?: NodeJS.Timeout;
  private busy = false;
  private asked = false;
  private lastPopup = 0;
  private readonly seen = new Map<string, { key: string; busy: { since: number | null } | null }>();
  constructor(private readonly log: (m: string) => void, private readonly own: OwnAiCheck, private readonly refresh: () => void) {}

  setLedger(l: LedgerService | undefined): void {
    this.ledger = l;
    clearInterval(this.timer);
    if (l) this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  /** For the side bar. */
  line(l: LedgerService): string {
    if (!on(l)) return 'Checks by itself, speaks up only when it matters';
    const s = readAuto(l.root);
    return s.last ?? 'Watching. Just go on prompting';
  }

  /** New answers. The first one that changed files is the moment to offer Autopilot, once for each project. */
  async captured(l: LedgerService, ids: readonly string[]): Promise<void> {
    if (l.autopilot !== undefined || this.asked || !ids.some(id => l.get(id)?.wrote?.length)) return;
    this.asked = true;
    const p = await vscode.window.showInformationMessage('CodeRoof can check the work of your AI by itself, while you go on prompting. You hear from it only when something is serious.', 'Switch On Autopilot', 'No, Thanks');
    if (this.ledger !== l) return;
    if (p === 'No, Thanks') l.setAutopilot('off');
    if (p === 'Switch On Autopilot') await this.toggle(l);
  }

  async toggle(l: LedgerService): Promise<void> {
    if (on(l)) { l.setAutopilot('off'); this.log('Autopilot: off.'); vscode.window.setStatusBarMessage('CodeRoof: Autopilot is off', 5000); return; }
    const ai = ownAi();
    const pick = await vscode.window.showInformationMessage('Switch on Autopilot for this project?', { modal: true, detail:
      'You go on prompting as always. After each answer that changed files, CodeRoof compares it with your code, on this computer and without AI. Clear untruths go back to the AI once, that uses one more round of your quota.\n\n'
      + (ai ? `When a piece of work is finished and touches something risky (login, money, stored data, input from outside, or a lot of code), your own Antigravity AI plays real situations through it. At most ${AUTO.deepADay} times a day, about 2 questions each. Small changes never use it.\n\n` : 'The deep check needs the command line program of Antigravity (`agy`), which was not found here. So only the checks without AI run.\n\n')
      + 'You get a message only when something is serious. The message after every answer goes away. Nothing in your code is changed.'
      + (ai && !maySend(l.root, ai) ? `\n\n${consentText(ai)}` : '') }, ...(ai ? ['Switch On', 'Only Without AI'] : ['Switch On']));
    if (!pick) return;
    const full = !!ai && pick === 'Switch On';
    if (full) allowSend(l.root, ai);
    // Older answers are not touched, the user did not ask for that.
    const s = readAuto(l.root); s.since = new Date().toISOString(); s.last = undefined; s.tired = {}; writeAuto(l.root, s);
    l.setAutopilot(full ? 'full' : 'quick');
    this.log(`Autopilot: ${full ? 'on' : 'on, without AI'}.`);
    vscode.window.setStatusBarMessage('$(shield) CodeRoof: Autopilot is on. Just go on prompting', 8000);
  }

  private chat(l: LedgerService, id: string) {
    const log = l.transcriptPath(id), last = l.turns().filter(t => t.sessionId === id).sort((a, b) => b.stepIndex - a.stepIndex)[0];
    let active = Date.parse(last?.timestamp ?? '') || 0, busy: { since: number | null } | null = null;
    try { if (log) active = Math.max(active, fs.statSync(log).mtimeMs); } catch { /* the chat log is gone */ }
    // A chat log can be many MB: read it again only when something happened.
    let size = 0;
    try { size = fs.statSync(coderoofPaths(l.root).inbox).size; } catch { /* no hook yet */ }
    const key = `${active}|${size}|${last?.stepIndex}`, known = this.seen.get(id);
    if (known?.key === key) return { active, busy: known.busy };
    try { const b = last && (stillWorking(l.root, last, log) ?? newQuestion(l.root, id, last.stepIndex, log)); if (b) busy = { since: b.since ? Date.parse(b.since) : null }; } catch { /* unreadable */ }
    this.seen.set(id, { key, busy });
    return { active, busy };
  }

  async tick(): Promise<void> {
    const l = this.ledger;
    if (!l || this.busy || !on(l) || !l.recording) return;
    this.busy = true;
    try {
      const todo = plan(readAuto(l.root), l.turns(), id => this.chat(l, id));
      for (const t of todo.quick) { if (this.ledger !== l) return; await this.quick(l, t); }
      for (const p of todo.pieces) { if (this.ledger !== l || !on(l)) return; await this.piece(l, p); }
    } catch (e) { this.log(`Autopilot: ${e instanceof Error ? e.message : String(e)}`); } finally { this.busy = false; }
  }

  private save(l: LedgerService, change: (s: AutoState) => void): void {
    const s = readAuto(l.root); change(s); writeAuto(l.root, s); this.refresh();
  }

  /** Without AI, a second or two. */
  private async quick(l: LedgerService, t: Turn): Promise<void> {
    const run = await verifyAnswer(l.root, t, { turns: l.turns(), files: l.answerFiles(t.id), earlier: l.earlierFiles(t.id) });
    if (this.ledger !== l || l.get(t.id)?.answer !== t.answer) return;
    const v = summarize(run), lies = v.results.filter(r => r.verdict === 'wrong'), calls = (v.found ?? []).filter(f => f.kind === 'api'), hard = (v.found ?? []).filter(f => f.kind === 'shortcut' && HARD.test(f.what));
    l.setVerification(t.id, v);
    this.log(`Autopilot, quick check of "${preview(t.prompt, 40)}": ${v.supported} true, ${v.wrong} wrong, ${v.found?.length ?? 0} places to look at.`);
    const [kind, text]: [Kind, string] | [null, string] = lies.length ? ['lie', `the AI wrote "${preview(lies[0].text, 90)}", but this is not true.`]
      : calls.length ? ['call', `${calls[0].file}:${calls[0].line} ${calls[0].what}.`]
      : hard.length ? ['unfinished', `${hard[0].file}:${hard[0].line} is not finished: ${hard[0].what}.`] : [null, ''];
    const n = lies.length + calls.length + hard.length;
    this.save(l, s => { s.last = kind ? `Last answer: ${n} ${n === 1 ? 'thing' : 'things'} to look at` : 'Last answer: nothing wrong found'; });
    if (kind) this.speak(l, kind, t.id, `${text}${n > 1 ? ` And ${n - 1} more.` : ''}`);
  }

  /** The user's own AI, only for risky work. */
  private async piece(l: LedgerService, p: Piece): Promise<void> {
    const work = p.turns.filter(t => t.wrote?.length), last = work[work.length - 1], end = Math.max(...p.turns.map(t => t.stepIndex)), s = readAuto(l.root);
    const done = (text?: string) => this.save(l, x => { x.marks[p.chat] = end; if (text) x.last = text; });
    if (last.deep && !last.deep.reading) { done(); return; } // the user was faster
    const risk = riskOf(mergeFiles(work.map(t => l.answerFiles(t.id))) ?? []), name = preview(last.prompt, 40);
    if (risk.score < AUTO.riskFrom) { this.log(`Autopilot: "${name}" is a small change (${risk.score}). No deep check.`); done(); return; }
    if (l.autopilot !== 'full') { done(); return; }
    const ai = ownAi();
    if (!ai || !maySend(l.root, ai)) { this.log('Autopilot: no deep check, Antigravity (`agy`) was not found or is not allowed for this project.'); done(); return; }
    if (this.own.isThinking || (s.notBefore && Date.now() < Date.parse(s.notBefore))) return; // later
    if (s.deep >= AUTO.deepADay || countOwnAi(l.root) >= CHECKS_A_DAY) { this.log(`Autopilot: "${name}" is risky (${risk.why.join(', ')}), but today's deep checks are used up.`); done(`Risky work not deep-checked, today's ${AUTO.deepADay} are used up`); return; }
    this.log(`Autopilot: deep check of "${name}", because of ${risk.why.join(', ')}.`);
    this.save(l, x => { x.marks[p.chat] = end; x.deep++; x.last = `Deep check is running: ${risk.why[0]}`; });
    try {
      const d = await this.own.think(l, last.id, p.turns.filter(t => t.stepIndex <= last.stepIndex));
      if (this.ledger !== l) return;
      const high = d?.problems.filter(x => x.serious === 'high') ?? [];
      this.save(l, x => { x.last = !d ? 'Watching. Just go on prompting' : high.length ? `Deep check: ${high.length} serious` : `Deep check: nothing serious (${risk.why[0]})`; });
      if (high.length) this.speak(l, 'deep', last.id, `${high[0].title}. ${preview(high[0].then, 160)}${high.length > 1 ? ` And ${high.length - 1} more.` : ''}`);
      else if (d) vscode.window.setStatusBarMessage('$(shield) CodeRoof Autopilot thought your last work through: nothing serious', 12_000);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      // The chat of the user needs the limit more than we do.
      this.save(l, x => { x.last = 'Deep check did not work, see the log'; if (/limit/i.test(why)) x.notBefore = new Date(Date.now() + 2 * 3_600_000).toISOString(); });
    }
  }

  /** One calm message. A kind that the user is tired of stays in the dashboard. */
  private speak(l: LedgerService, kind: Kind, id: string, text: string): void {
    if (silent(readAuto(l.root), kind)) { this.log(`Autopilot stays silent (${kind}): ${text}`); return; }
    if (kind !== 'deep' && Date.now() - this.lastPopup < AUTO.popupEveryMs) { vscode.window.setStatusBarMessage(`$(warning) CodeRoof: ${text}`, 20_000); return; }
    this.lastPopup = Date.now();
    this.log(`Autopilot: ${text}`);
    const t = l.get(id), repair = t && repairPrompt(t) ? ['Copy Repair Prompt'] : [];
    void vscode.window.showWarningMessage(`CodeRoof: ${text}`, ...repair, 'Show', 'Not Useful').then(p => {
      this.save(l, s => learn(s, kind, p === 'Not Useful' ? 'not useful' : p ? 'used' : 'closed'));
      if (p === 'Copy Repair Prompt') void vscode.commands.executeCommand('coderoof.copyRepair', id);
      if (p === 'Show') void vscode.window.showTextDocument(turnUri(id), { preview: true });
      if (p === 'Not Useful' && silent(readAuto(l.root), kind)) void vscode.window.showInformationMessage('CodeRoof: understood. Such messages do not come any more, you find them in the dashboard. Switch Autopilot off and on to get them again.');
    });
  }

  dispose(): void { clearInterval(this.timer); this.ledger = undefined; }
}
