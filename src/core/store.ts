// LedgerStore — CodeRoof's own permanent copy of every turn (.coderoof/ledger.json).
// Writes are atomic (temp file + rename) so a crash can never leave a half-written ledger.

import * as fs from 'fs';
import { coderoofPaths } from './paths';
import { LedgerFile, Turn, TurnStatus } from './types';

const emptyLedger = (): LedgerFile => ({ version: 1, inboxOffset: 0, cursors: {}, transcripts: {}, deleted: [], pauses: [], turns: [] });

export class LedgerStore {
  private data: LedgerFile = emptyLedger();
  private readonly file: string;

  constructor(projectRoot: string) {
    this.file = coderoofPaths(projectRoot).ledger;
  }

  load(): this {
    if (!fs.existsSync(this.file)) {
      this.data = emptyLedger();
      return this;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as LedgerFile;
      this.data = { ...emptyLedger(), ...parsed };
    } catch {
      // Corrupted file: keep it for recovery, start fresh. Transcripts are re-read via catch-up.
      fs.copyFileSync(this.file, `${this.file}.corrupt-${Date.now()}`);
      this.data = emptyLedger();
    }
    return this;
  }

  save(): void {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  get inboxOffset(): number { return this.data.inboxOffset; }
  set inboxOffset(n: number) { this.data.inboxOffset = n; }

  getCursor(sessionId: string): number { return this.data.cursors[sessionId] ?? 0; }
  setCursor(sessionId: string, stepIndex: number): void { this.data.cursors[sessionId] = stepIndex; }

  getTranscriptPath(sessionId: string): string | undefined { return this.data.transcripts[sessionId]; }
  setTranscriptPath(sessionId: string, p: string): void { this.data.transcripts[sessionId] = p; }
  sessions(): string[] { return Object.keys(this.data.transcripts); }

  all(): readonly Turn[] { return this.data.turns; }
  get(id: string): Turn | undefined { return this.data.turns.find(t => t.id === id); }

  byStatus(status: TurnStatus): Turn[] { return this.data.turns.filter(t => t.status === status); }

  /** Latest turn overall, or in one session. */
  latest(sessionId?: string): Turn | undefined {
    const list = sessionId ? this.data.turns.filter(t => t.sessionId === sessionId) : this.data.turns;
    return [...list].sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.stepIndex - b.stepIndex).at(-1);
  }

  /** Start a pause period (no-op if already paused). */
  startPause(at = new Date().toISOString()): void {
    const last = this.data.pauses.at(-1);
    if (last && last.to === null) return;
    this.data.pauses.push({ from: at, to: null });
  }

  /** End the current pause period (no-op if not paused). */
  endPause(at = new Date().toISOString()): void {
    const last = this.data.pauses.at(-1);
    if (last && last.to === null) last.to = at;
  }

  /** True if a message sent at `iso` falls inside a pause period. */
  wasPausedAt(iso: string): boolean {
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return false;
    return this.data.pauses.some(p => t >= Date.parse(p.from) && (p.to === null || t <= Date.parse(p.to)));
  }

  /** Removes a turn. The cursor is kept, so it is not re-imported from the transcript. */
  delete(id: string): boolean {
    const before = this.data.turns.length;
    this.data.turns = this.data.turns.filter(t => t.id !== id);
    if (this.data.turns.length === before) return false;
    // Remember it, so re-reading the transcript never brings it back.
    if (!this.data.deleted.includes(id)) this.data.deleted.push(id);
    return true;
  }

  /** Returns 'added' | 'updated' | 'unchanged'. */
  upsert(turn: Turn): 'added' | 'updated' | 'unchanged' {
    if (this.data.deleted.includes(turn.id)) return 'unchanged';
    const i = this.data.turns.findIndex(t => t.id === turn.id);
    if (i === -1) {
      this.data.turns.push(turn);
      return 'added';
    }
    const old = this.data.turns[i];
    if (old.answer === turn.answer && old.answerStepIndex === turn.answerStepIndex) return 'unchanged';
    // The AI kept working on this turn (tool loop) → refresh the answer text,
    // but never touch anything the user or the classifier decided.
    this.data.turns[i] = {
      ...old,
      answer: turn.answer,
      answerStepIndex: turn.answerStepIndex,
      inputTokens: turn.inputTokens,
      outputTokens: turn.outputTokens,
      toolCalls: turn.toolCalls,
      model: turn.model,
      updatedAt: turn.updatedAt,
    };
    return 'updated';
  }
}
