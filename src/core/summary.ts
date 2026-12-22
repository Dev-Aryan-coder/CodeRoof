// .coderoof/summary.md — a small always-current overview (counts + last 10 decisions).
// Refreshed after every ledger change; also printed by `coderoof.js summary`. 0 AI tokens.

import * as fs from 'fs';
import * as path from 'path';
import { countByStatus, preview } from './ledgerOps';
import { coderoofPaths } from './paths';
import { Turn } from './types';

const MARK: Record<string, string> = { AGREED: '✓', DISAGREED: '✗', OPEN: '○', NEEDS_REVIEW: '?', SUPERSEDED: '↺' };

export function renderSummary(turns: readonly Turn[], projectName: string, recording = true, now = new Date()): string {
  const c = countByStatus(turns);
  const decided = turns
    .filter(t => t.status === 'AGREED' || t.status === 'DISAGREED' || t.status === 'SUPERSEDED')
    .sort((a, b) => (b.updatedAt || b.timestamp).localeCompare(a.updatedAt || a.timestamp))
    .slice(0, 10);
  const lastCapture = turns.reduce<string | null>((m, t) => (!m || t.capturedAt > m ? t.capturedAt : m), null);
  const lines = [
    `# CodeRoof — ${projectName}`,
    '',
    `_Updated ${now.toLocaleString()} · recording ${recording ? 'ON' : 'PAUSED'}` +
      (lastCapture ? ` · last capture ${new Date(lastCapture).toLocaleString()}` : '') + '_',
    '',
    `**${c.AGREED} agreed** · ${c.DISAGREED} disagreed · ${c.OPEN} open · ${c.NEEDS_REVIEW} need review` +
      (c.SUPERSEDED ? ` · ${c.SUPERSEDED} replaced` : '') + ` · ${turns.length} total`,
    '',
    '## Latest decisions',
    '',
    ...(decided.length
      ? decided.map(t => `- ${MARK[t.status]} ${preview(t.prompt, 90)} _(${t.source === 'evidence' ? 'your code' : t.source}${t.note ? ` · note: ${preview(t.note, 40)}` : ''})_`)
      : ['_None yet — use ✓ Agree / ✗ Reject in the CodeRoof sidebar._']),
    '',
  ];
  if (c.NEEDS_REVIEW) lines.push(`> ${c.NEEDS_REVIEW} answer(s) need your review — CodeRoof: Review Queue.`, '');
  return lines.join('\n');
}

/** Never throws — the summary is a convenience, it must not break recording. */
export function writeSummary(root: string, turns: readonly Turn[], recording: boolean): boolean {
  try {
    const file = coderoofPaths(root).summary;
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, renderSummary(turns, path.basename(root), recording));
    fs.renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}
