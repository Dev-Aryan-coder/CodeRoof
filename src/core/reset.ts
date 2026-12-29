// "CodeRoof: Reset Project Data" — starts the project's ledger from zero WITHOUT destroying anything:
// the data files are moved into .coderoof/reset-<date>/, so a reset can be undone by moving them back.
// Kept: config.json (recording on/off) and bin/ (hook + CLI), so capture keeps working.

import * as fs from 'fs';
import * as path from 'path';
import { coderoofPaths } from './paths';

export interface ResetResult { folder: string | null; moved: string[] }

export function resetProjectData(projectRoot: string, now = new Date()): ResetResult {
  const p = coderoofPaths(projectRoot);
  const files = [p.ledger, `${p.ledger}.bak`, p.inbox, p.pending, p.summary, p.hookLog, p.sentLog, p.history, path.join(p.dir, 'autocheck.jsonl')]
    .filter(f => fs.existsSync(f));
  if (!files.length) return { folder: null, moved: [] };
  const stamp = now.toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  const folder = path.join(p.dir, `reset-${stamp}`);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, '.gitignore'), '*\n'); // old chats and code never belong in git
  const moved: string[] = [];
  for (const f of files) {
    fs.renameSync(f, path.join(folder, path.basename(f)));
    moved.push(path.basename(f));
  }
  return { folder, moved };
}

/** Last `n` lines of .coderoof/hook.log (errors from the capture hook), or [] if there are none. */
export function hookLogTail(projectRoot: string, n = 20): string[] {
  try {
    return fs.readFileSync(coderoofPaths(projectRoot).hookLog, 'utf8').split(/\r?\n/).filter(Boolean).slice(-n);
  } catch {
    return [];
  }
}
