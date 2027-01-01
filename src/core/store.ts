// LedgerStore — CodeRoof's own permanent copy of every turn (.coderoof/ledger.json).
//
// Hardening (Phase 10):
//  • Atomic writes: temp file + rename, so a crash never leaves a half-written ledger.
//  • Backup: the previous ledger is kept as ledger.json.bak; a corrupted or missing ledger is recovered from it.
//  • Two windows on one project: saves take a short lock file, and if the other window saved in the meantime,
//    both sets of changes are merged (three-way, per answer) instead of the last save winning.

import * as fs from 'fs';
import * as path from 'path';
import { coderoofPaths } from './paths';
import { LedgerFile, Turn, TurnStatus } from './types';

const emptyLedger = (): LedgerFile => ({ version: 1, inboxOffset: 0, cursors: {}, transcripts: {}, deleted: [], pauses: [], turns: [] });

/** How the last load went (shown to the user when something had to be repaired). */
export type LoadOutcome = 'new' | 'ok' | 'recovered-backup' | 'reset-corrupt';

const LOCK_STALE_MS = 10_000;
const LOCK_WAIT_MS = 3_000;
/** One save takes milliseconds. Only a lock that is held for longer than this is taken over after the wait. */
const LOCK_HELD_MS = 2_000;
/** Never wait for ever, whatever the clock of the file says. */
const LOCK_GIVE_UP_MS = 15_000;

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Windows: a rename can fail for a moment while another process (antivirus, the other window) reads the file. */
function renameRetry(from: string, to: string): void {
  for (let i = 0; ; i++) {
    try { fs.renameSync(from, to); return; } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (i >= 8 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw err;
      sleep(25 * (i + 1));
    }
  }
}

function parseLedger(text: string): LedgerFile | null {
  try {
    const parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as Partial<LedgerFile>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.turns)) return null;
    const d = { ...emptyLedger(), ...parsed } as LedgerFile;
    d.turns = d.turns.filter(t => t && typeof t.id === 'string');
    return d;
  } catch {
    return null;
  }
}

function readText(file: string): string | null {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}

const ser = (x: unknown) => JSON.stringify(x);

/** Three-way merge of one value: ours if we changed it since `base`, otherwise theirs. */
function pick<T>(base: T | undefined, ours: T, theirs: T): T {
  return ser(ours) !== ser(base) ? ours : theirs;
}

/** Three-way set merge: everything either side has, minus what either side removed since `base`. */
function mergeSet(base: readonly string[], ours: readonly string[], theirs: readonly string[]): string[] {
  const b = new Set(base), o = new Set(ours), t = new Set(theirs);
  const out = new Set([...theirs, ...ours]);
  for (const x of b) if (!o.has(x) || !t.has(x)) out.delete(x);
  return [...out];
}

/**
 * Merges this window's changes (`ours`, made since `base` was read) with the file another window saved (`theirs`).
 * Per answer: changed here → ours; otherwise → theirs; deleted on either side → gone.
 */
export function mergeLedgers(base: LedgerFile | null, ours: LedgerFile, theirs: LedgerFile): LedgerFile {
  const b = base ?? emptyLedger();
  const baseById = new Map(b.turns.map(t => [t.id, t]));
  const oursById = new Map(ours.turns.map(t => [t.id, t]));
  const theirsById = new Map(theirs.turns.map(t => [t.id, t]));
  const deleted = mergeSet(b.deleted, ours.deleted, theirs.deleted);
  const gone = new Set(deleted);

  const turns: Turn[] = [];
  const ids = [...theirsById.keys(), ...[...oursById.keys()].filter(id => !theirsById.has(id))];
  for (const id of ids) {
    if (gone.has(id)) continue;
    const bt = baseById.get(id), o = oursById.get(id), t = theirsById.get(id);
    const oursChanged = !!o && (!bt || ser(o) !== ser(bt));
    if (oursChanged) turns.push(o!);
    else if (o && t) turns.push(t);
    else if (!o && t && !bt) turns.push(t);   // new in the other window
    // else: removed on one side (and unchanged on the other) → stays removed
  }

  const cursors: Record<string, number> = { ...theirs.cursors };
  for (const [k, v] of Object.entries(ours.cursors)) cursors[k] = Math.max(v, cursors[k] ?? 0);

  return {
    ...theirs,
    version: 1,
    inboxOffset: Math.max(ours.inboxOffset, theirs.inboxOffset),
    cursors,
    transcripts: { ...theirs.transcripts, ...ours.transcripts },
    deleted,
    pauses: pick(b.pauses, ours.pauses, theirs.pauses),
    turns,
  };
}

export class LedgerStore {
  private data: LedgerFile = emptyLedger();
  private readonly file: string;
  private readonly bak: string;
  /** Exact text of the ledger as last read from / written to disk (the merge base). */
  private baseText: string | null = null;
  /** mtime + size of the ledger when we last read/wrote it — a different stamp means another window saved. */
  private stamp = '';
  loadOutcome: LoadOutcome = 'new';
  /** Where an unreadable ledger was copied to (kept so nothing is lost). */
  corruptCopy?: string;

  constructor(projectRoot: string) {
    this.file = coderoofPaths(projectRoot).ledger;
    this.bak = `${this.file}.bak`;
  }

  private statStamp(): string {
    try { const st = fs.statSync(this.file); return `${st.mtimeMs}:${st.size}`; } catch { return 'missing'; }
  }

  load(): this {
    this.corruptCopy = undefined;
    const text = readText(this.file);
    const parsed = text === null ? null : parseLedger(text);
    if (parsed) {
      this.data = parsed;
      this.baseText = text;
      this.loadOutcome = 'ok';
      this.stamp = this.statStamp();
      return this;
    }
    if (text !== null) {
      // Corrupted file: keep a copy so nothing is lost, then fall back to the backup.
      this.corruptCopy = `${this.file}.corrupt-${Date.now()}`;
      try { fs.copyFileSync(this.file, this.corruptCopy); } catch { this.corruptCopy = undefined; }
    }
    const bakText = readText(this.bak);
    const fromBak = bakText === null ? null : parseLedger(bakText);
    if (fromBak) {
      this.data = fromBak;
      this.loadOutcome = 'recovered-backup';
      // Put the good copy back in place right away.
      this.baseText = null;
      this.stamp = '';
      this.save();
      return this;
    }
    // Nothing usable: start empty. Chats are re-read from their transcripts on the next sync.
    this.data = emptyLedger();
    this.baseText = null;
    this.stamp = this.statStamp();
    this.loadOutcome = text === null ? 'new' : 'reset-corrupt';
    return this;
  }

  /**
   * Re-reads the ledger if another window (or the CLI) saved it. Returns true if anything was loaded.
   * Every change in this window is saved right away, so there is nothing unsaved to lose here.
   */
  reloadIfChanged(): boolean {
    const st = this.statStamp();
    if (st === this.stamp || st === 'missing') return false;
    const text = readText(this.file);
    const parsed = text === null ? null : parseLedger(text);
    if (!parsed) return false; // mid-write or broken — keep what we have; the next save repairs it
    this.stamp = st;
    if (text === this.baseText) return false;
    this.data = parsed;
    this.baseText = text;
    return true;
  }

  save(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    this.withLock(() => {
      // Did another window save since we last read/wrote? Then merge instead of overwriting its changes.
      let diskValid = true; // unchanged since our last read/write → it is our own good copy
      if (this.statStamp() !== this.stamp) {
        const diskText = readText(this.file);
        const theirs = diskText === null ? null : parseLedger(diskText);
        diskValid = !!theirs;
        if (theirs && diskText !== this.baseText) {
          const base = this.baseText === null ? null : parseLedger(this.baseText);
          this.data = mergeLedgers(base, this.data, theirs);
        }
      }
      const text = JSON.stringify(this.data, null, 2);
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, text);
      if (diskValid && fs.existsSync(this.file)) {
        // Never back up a broken file over a good backup.
        try { fs.copyFileSync(this.file, this.bak); } catch { /* backup is best-effort */ }
      }
      renameRetry(tmp, this.file);
      this.baseText = text;
      this.stamp = this.statStamp();
    });
  }

  /** A short-lived lock file so two windows never write at the same moment. Stale locks (crash) are taken over. */
  private withLock(fn: () => void): void {
    const lock = `${this.file}.lock`;
    const started = Date.now();
    for (;;) {
      try {
        const fd = fs.openSync(lock, 'wx');
        fs.writeSync(fd, String(process.pid));
        fs.closeSync(fd);
        break;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        // Windows: while another window is deleting the lock file, creating it fails with EPERM/EACCES/EBUSY
        // instead of EEXIST — that also just means "busy", so wait like for EEXIST (but never forever).
        const busy = code === 'EPERM' || code === 'EACCES' || code === 'EBUSY';
        if (code !== 'EEXIST' && !busy) throw err;
        if (busy && Date.now() - started > LOCK_WAIT_MS * 2) throw err;
        let age = 0;
        try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { sleep(5); continue; }
        const waited = Date.now() - started;
        // A young lock belongs to a window that is saving right now: taking it away would lose that window's answers.
        if (age > LOCK_STALE_MS || (waited > LOCK_WAIT_MS && age > LOCK_HELD_MS) || waited > LOCK_GIVE_UP_MS) {
          try { fs.unlinkSync(lock); } catch { /* someone else took it over */ }
          continue;
        }
        sleep(20);
      }
    }
    try { fn(); } finally {
      try { fs.unlinkSync(lock); } catch { /* already gone */ }
    }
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

  /**
   * Removes matching turns WITHOUT remembering them as deleted (used for demo data, which can be loaded again).
   * Returns how many were removed.
   */
  purge(match: (t: Turn) => boolean): number {
    const before = this.data.turns.length;
    const gone = new Set(this.data.turns.filter(match).map(t => t.id));
    this.data.turns = this.data.turns.filter(t => !gone.has(t.id));
    this.data.deleted = this.data.deleted.filter(id => !gone.has(id) && !id.startsWith('demo:'));
    return before - this.data.turns.length;
  }

  /** Adds the written files to an answer that has no list yet. Nothing else changes. */
  addWrote(id: string, wrote: string[]): void {
    const t = this.get(id);
    if (t && !t.wrote && wrote.length) t.wrote = wrote;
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
      // These speak about the older text.
      ...(old.answer === turn.answer ? {} : { verification: null, deep: null }),
      // The final answer may name more files than the first one did.
      ...(turn.kind ? { kind: turn.kind, files: turn.files } : {}),
      ...(turn.wrote ? { wrote: turn.wrote } : {}),
    };
    return 'updated';
  }
}
