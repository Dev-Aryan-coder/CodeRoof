// Ingest: .coderoof/inbox.jsonl (from the Stop hook) → read Antigravity transcripts → upsert Turns.

import * as fs from 'fs';
import * as path from 'path';
import { coderoofPaths } from './paths';
import { LedgerStore } from './store';
import { extractTurns, parseTranscript } from './transcript';
import { InboxEvent, Turn } from './types';

export interface IngestResult {
  added: number;
  /** Ids of the turns added in this run (for capture notifications). */
  addedIds: string[];
  updated: number;
  skippedCommands: number;
  /** Messages sent while recording was paused. */
  skippedPaused: number;
  badLines: number;
  sessions: string[];
  errors: string[];
}

/** Only ever read Antigravity transcript files — never an arbitrary path from the inbox. */
export function isSafeTranscriptPath(p: unknown): p is string {
  return typeof p === 'string' && path.isAbsolute(p) && path.basename(p) === 'transcript_full.jsonl';
}

/** Reads new inbox lines since the stored byte offset. */
function readNewInboxEvents(projectRoot: string, store: LedgerStore, result: IngestResult): InboxEvent[] {
  const p = coderoofPaths(projectRoot);
  if (!fs.existsSync(p.inbox)) return [];

  const size = fs.statSync(p.inbox).size;
  if (size < store.inboxOffset) store.inboxOffset = 0; // inbox was truncated/reset
  if (size === store.inboxOffset) return [];

  const fd = fs.openSync(p.inbox, 'r');
  const buf = Buffer.alloc(size - store.inboxOffset);
  fs.readSync(fd, buf, 0, buf.length, store.inboxOffset);
  fs.closeSync(fd);

  const text = buf.toString('utf8');
  const lastNewline = text.lastIndexOf('\n');
  if (lastNewline === -1) return []; // only a partial line so far — wait for the rest
  const complete = text.slice(0, lastNewline + 1);
  store.inboxOffset += Buffer.byteLength(complete);

  const events: InboxEvent[] = [];
  for (const line of complete.split('\n')) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line) as InboxEvent;
      if (typeof e.conversationId === 'string' && isSafeTranscriptPath(e.transcriptPath)) {
        events.push(e);
        continue;
      }
    } catch { /* fall through */ }
    result.badLines++;
    fs.appendFileSync(p.pending, line + '\n');
  }
  return events;
}

/** Reads one conversation's transcript from its cursor and upserts the turns. */
function ingestSession(sessionId: string, transcriptPath: string, store: LedgerStore, result: IngestResult, now: string) {
  if (!fs.existsSync(transcriptPath)) {
    result.errors.push(`Transcript not found for ${sessionId}: ${transcriptPath}`);
    return;
  }
  const steps = parseTranscript(fs.readFileSync(transcriptPath, 'utf8'));
  // Re-read from the last turn (inclusive) so a turn that was still running last time gets its final answer.
  const raws = extractTurns(steps, store.getCursor(sessionId));

  for (const r of raws) {
    if (r.isCoderoofCommand) {
      result.skippedCommands++;
    } else if (store.wasPausedAt(r.timestamp)) {
      result.skippedPaused++;
    } else {
      const turn: Turn = {
        id: `${sessionId}:${r.stepIndex}`,
        sessionId,
        stepIndex: r.stepIndex,
        answerStepIndex: r.answerStepIndex,
        timestamp: r.timestamp,
        prompt: r.prompt,
        answer: r.answer,
        model: r.model,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        toolCalls: r.toolCalls,
        status: 'OPEN',
        source: 'pending',
        confidence: null,
        reason: null,
        topic: null,
        supersededById: null,
        supersedeSuggestion: null,
        note: null,
        capturedAt: now,
        updatedAt: now,
        ...(r.codeKind ? { kind: r.codeKind, files: r.files } : {}),
      };
      const outcome = store.upsert(turn);
      if (outcome === 'added') {
        result.added++;
        result.addedIds.push(turn.id);
      }
      if (outcome === 'updated') result.updated++;
    }
    store.setCursor(sessionId, Math.max(store.getCursor(sessionId), r.stepIndex));
  }
  if (!result.sessions.includes(sessionId)) result.sessions.push(sessionId);
}

/**
 * Processes new inbox events. With `catchUp`, also re-reads every known conversation
 * (used on extension start, so chats that happened while the editor was closed are captured).
 */
export function ingest(projectRoot: string, store: LedgerStore, opts: { catchUp?: boolean } = {}): IngestResult {
  const result: IngestResult = { added: 0, addedIds: [], updated: 0, skippedCommands: 0, skippedPaused: 0, badLines: 0, sessions: [], errors: [] };
  const now = new Date().toISOString();

  const toRead = new Map<string, string>();
  for (const e of readNewInboxEvents(projectRoot, store, result)) {
    store.setTranscriptPath(e.conversationId, e.transcriptPath);
    toRead.set(e.conversationId, e.transcriptPath);
  }
  if (opts.catchUp) {
    for (const s of store.sessions()) toRead.set(s, store.getTranscriptPath(s)!);
  }

  for (const [sessionId, transcriptPath] of toRead) {
    try {
      ingestSession(sessionId, transcriptPath, store, result, now);
    } catch (err) {
      result.errors.push(`${sessionId}: ${String(err)}`);
    }
  }

  store.save();
  return result;
}
