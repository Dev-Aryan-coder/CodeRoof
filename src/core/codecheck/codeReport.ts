// `coderoof.js codereport` — 0-AI facts for /codereport: files touched + code answers from the ledger.

import * as fs from 'fs';
import * as path from 'path';
import { newestFirst, preview } from '../ledgerOps';
import { isFileCodeKind, Turn } from '../types';
import { fileModifiedIn } from '../reports/export';
import { splitCodeAnswers, staleFiles } from '../reports/model';
import { pickFiles } from './files';

const STATUS_MARK: Record<string, string> = { AGREED: '✓', DISAGREED: '✗', OPEN: '○', NEEDS_REVIEW: '?', SUPERSEDED: '↺' };

export function renderCodeReportFacts(root: string, turns: readonly Turn[], now = Date.now()): string {
  const code = turns.filter(t => isFileCodeKind(t.kind));
  const changed = pickFiles(root, [], now);
  const touched = new Set<string>([...changed.files, ...code.flatMap(t => t.files ?? [])]);
  const lines = (f: string) => {
    try { return fs.readFileSync(path.join(root, f), 'utf8').split(/\r?\n/).length; } catch { return null; }
  };

  const out = [`# CodeRoof code report — ${path.basename(root)} (0 AI tokens)`, '', '## Files touched', ''];
  if (!touched.size) out.push('- none found (no changed files and no code commands yet)');
  for (const f of [...touched].sort()) {
    const n = lines(f);
    out.push(`- ${f}${n === null ? ' (deleted)' : ` — ${n} lines`}`);
  }

  // Same rule as the Code Report file: everything discussed (with its status) except what you rejected or replaced.
  // Newest answer per command + files; older ones are only counted.
  const split = splitCodeAnswers(code);
  const inReport = newestFirst(split.current);
  const agreed = inReport.filter(t => t.status === 'AGREED').length;
  const modified = fileModifiedIn(root);
  out.push('', `## Code answers in the Code Report (${inReport.length} · ${agreed} agreed)`, '');
  if (!inReport.length) out.push('- none yet — run /codeunderstand, /codereview or /codetest on your files');
  for (const t of inReport) {
    const st = staleFiles(t, modified);
    const warn = st.changed.length ? ' · ⚠ file changed since' : st.deleted.length ? ' · ⚠ file deleted' : '';
    out.push(`- ${STATUS_MARK[t.status]} ${preview(t.prompt, 70)} — ${(t.files ?? []).join(', ') || 'changed files'} (${new Date(t.timestamp).toLocaleDateString()})${warn}`);
  }
  if (split.older.length) out.push('', `${split.older.length} earlier answer(s) to the same command on the same files are listed by title only.`);

  const rejected = newestFirst(code.filter(t => t.status === 'DISAGREED'));
  if (rejected.length) {
    out.push('', `## Left out — you disagreed (${rejected.length})`, '');
    for (const t of rejected) out.push(`- ✗ ${preview(t.prompt, 70)}`);
  }
  out.push('', 'Legend: ✓ agreed · ○ open · ? to decide. Code Report files: /codereport-pdf or /codereport-word (word for word, 0 AI tokens).');
  return out.join('\n');
}
