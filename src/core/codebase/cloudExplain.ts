// Phase 13 / W5 (CodeRoof Pro) — file explanations by CodeRoof AI (server, codebase credits) instead of the IDE's AI.
// What leaves the PC per file: its path, language, a few measured facts and its code with secrets masked
// (redactSecrets) — cut to 12,000 characters. Files the scan never reads (.env, keys) are never sent.
// The answers become one recorded /codebase-understand answer (status Open), so the Guide, the per-file ✓/✗ and
// the "explain only new or changed files" cache work exactly as for IDE-AI answers.

import * as fs from 'fs';
import * as path from 'path';
import { redactSecrets } from '../sanitizer';
import { Turn } from '../types';
import { CodebaseMap } from './map';
import { IndexedFile } from './scan';

/** Must match the server's ExplainPrompt.MAX_CODE_CHARS / CodebaseController.MAX_FILES_PER_CALL. */
export const CLOUD_EXPLAIN = { maxCodeChars: 12_000, filesPerCall: 3, maxContextChars: 1_500 };

export interface CloudFilePayload { path: string; language: string; context: string; content: string }

/** Exactly what is sent for one file. Null when the file can no longer be read. */
export function cloudFilePayload(root: string, f: IndexedFile, map: CodebaseMap): { payload: CloudFilePayload; masked: number } | null {
  let raw: string;
  try { raw = fs.readFileSync(path.join(root, f.path), 'utf8'); } catch { return null; }
  const masked = redactSecrets(raw);
  const maskedCount = (masked.match(/\[REDACTED[^\]]*\]|\[EMAIL\]/g) ?? []).length - (raw.match(/\[REDACTED[^\]]*\]|\[EMAIL\]/g) ?? []).length;
  const by = map.importedBy.get(f.path) ?? [];
  const entry = map.entryPoints.find(e => e.path === f.path);
  const context = [
    `${f.lines} lines of ${f.language}`,
    entry ? `Starting point of the program (${entry.why})` : '',
    f.uses.length ? `Uses project files: ${f.uses.join(', ')}` : 'Uses no other project file',
    by.length ? `Used by: ${by.join(', ')}` : 'No other project file uses it',
    f.exports.length ? `Offers to other files: ${f.exports.slice(0, 20).join(', ')}` : '',
  ].filter(Boolean).join('\n').slice(0, CLOUD_EXPLAIN.maxContextChars);
  const content = masked.length > CLOUD_EXPLAIN.maxCodeChars ? masked.slice(0, CLOUD_EXPLAIN.maxCodeChars) : masked;
  return { payload: { path: f.path, language: f.language, context, content }, masked: Math.max(0, maskedCount) };
}

/** One recorded answer holding the explanations of one run (status Open: the user can ✓/✗ each file). */
export function cloudExplainTurn(summaries: readonly { path: string; text: string }[], now = new Date(), ownAi?: string): Turn {
  const iso = now.toISOString();
  const files = summaries.map(s => s.path);
  return {
    id: `coderoof-ai:${now.getTime()}`,
    sessionId: 'coderoof-ai',
    stepIndex: now.getTime(),
    answerStepIndex: now.getTime(),
    timestamp: iso,
    prompt: ownAi ? `/codebase-understand — explained by ${ownAi} (${files.length} file${files.length === 1 ? '' : 's'})` : `/codebase-understand — explained by CodeRoof AI (${files.length} file${files.length === 1 ? '' : 's'}, ${files.length} codebase credit${files.length === 1 ? '' : 's'})`,
    answer: summaries.map(s => `### ${s.path}\n\n${s.text.trim()}`).join('\n\n'),
    model: ownAi ?? 'CodeRoof AI',
    inputTokens: 0,
    outputTokens: 0,
    toolCalls: 0,
    status: 'OPEN',
    source: ownAi ? 'rules' : 'cloud',
    confidence: null,
    reason: `Explanations written by ${ownAi ?? 'CodeRoof AI'} — check each file and agree or disagree.`,
    topic: 'codebase',
    supersededById: null,
    supersedeSuggestion: null,
    note: null,
    capturedAt: iso,
    updatedAt: iso,
    kind: 'codebase-understand',
    files,
  };
}
