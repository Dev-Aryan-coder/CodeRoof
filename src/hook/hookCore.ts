// Logic of the Antigravity hooks. Stop: an answer is finished. PreToolUse: the AI is about to write a file, so the
// text it holds now is kept first (.coderoof/history). Kept dependency-free (Node built-ins only) because
// dist/hook.js is copied into every project's .coderoof/bin/ and run by Antigravity.
//
// Rules: never block or break the chat — no network, no output, always exit 0, finish in milliseconds.

import * as fs from 'fs';
import * as path from 'path';
import { noteBefore } from '../core/codeStore';

export interface HookPayload {
  hookEventName?: string;
  conversationId?: string;
  transcriptPath?: string;
  cwd?: string;
  workspacePaths?: string[];
  fullyIdle?: boolean;
  /** PreToolUse only. */
  toolCall?: { name?: unknown; args?: Record<string, unknown> };
}

const UNUSED_DAYS = 30;
/** The extension leaves a sign in .coderoof/active. No sign for 30 days: it was uninstalled, so we stop too. */
function unused(dir: string, now: Date): boolean {
  try { return now.getTime() - fs.statSync(path.join(dir, 'active')).mtimeMs > UNUSED_DAYS * 86_400_000; } catch { return false; }
}

export type HookOutcome = 'unused' | 'kept' | 'appended' | 'ignored-event' | 'not-connected' | 'recording-off' | 'invalid-payload';

/** Finds the project that has CodeRoof connected (.coderoof/config.json). */
export function findProjectRoot(p: HookPayload): string | null {
  const candidates = [...(p.workspacePaths ?? []), p.cwd].filter((x): x is string => typeof x === 'string' && !!x);
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, '.coderoof', 'config.json'))) return c;
  }
  return null;
}

export function handleHookPayload(payload: HookPayload, now = new Date()): HookOutcome {
  const before = payload.hookEventName === 'PreToolUse';
  if (!before && payload.hookEventName !== 'Stop') return 'ignored-event';
  if (typeof payload.conversationId !== 'string' || typeof payload.transcriptPath !== 'string') return 'invalid-payload';

  const root = findProjectRoot(payload);
  if (!root) return 'not-connected';

  const dir = path.join(root, '.coderoof');
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));
    if (cfg && cfg.recording === false) return 'recording-off';
  } catch {
    // Unreadable config → treat as recording on (config is written by the extension).
  }

  if (unused(dir, now)) return 'unused';
  if (before) {
    const { name, args } = payload.toolCall ?? {}, file = args?.Path;
    if ((name !== 'write_file' && name !== 'edit_file') || typeof file !== 'string') return 'ignored-event';
    const abs = path.resolve(payload.cwd ?? root, file.trim().replace(/^"|"$/g, ''));
    return noteBefore(root, payload.conversationId, abs, now) ? 'kept' : 'ignored-event';
  }

  const line = JSON.stringify({
    v: 1,
    event: payload.hookEventName,
    conversationId: payload.conversationId,
    transcriptPath: payload.transcriptPath,
    fullyIdle: typeof payload.fullyIdle === 'boolean' ? payload.fullyIdle : null,
    ts: now.toISOString(),
  });
  fs.appendFileSync(path.join(dir, 'inbox.jsonl'), line + '\n');
  return 'appended';
}

/** Best-effort error log next to the inbox; never throws. */
export function logHookError(payload: HookPayload | null, err: unknown): void {
  try {
    const root = payload ? findProjectRoot(payload) : null;
    if (!root) return;
    const file = path.join(root, '.coderoof', 'hook.log');
    try { if (fs.statSync(file).size > 200_000) fs.rmSync(file); } catch { /* not there yet */ }
    fs.appendFileSync(
      file,
      `${new Date().toISOString()} ${err instanceof Error ? err.stack : String(err)}\n`,
    );
  } catch {
    /* give up silently */
  }
}
