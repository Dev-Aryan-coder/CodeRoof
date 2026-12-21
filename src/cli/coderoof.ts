// CodeRoof command-line tool — same core code as the extension, no editor needed.
//   node cli.js summary [projectRoot]
//   node cli.js pdf|docx|md [projectRoot]
// Used by chat slash commands (/report, /report_pdf, /report_word) in Phase 8.

import * as path from 'path';
import { isConnected } from '../core/config';
import { countByStatus, preview } from '../core/ledgerOps';
import { exportReport, ReportFormat } from '../core/reports/export';
import { LedgerStore } from '../core/store';

async function main() {
  const [cmd = 'summary', rootArg] = process.argv.slice(2);
  const root = path.resolve(rootArg ?? process.cwd());
  if (!isConnected(root)) {
    console.log(`CodeRoof is not connected in ${root}. Run "CodeRoof: Connect Project" in the editor.`);
    process.exit(1);
  }
  const turns = new LedgerStore(root).load().all();

  if (cmd === 'summary') {
    const c = countByStatus(turns);
    const lines = [
      `CodeRoof — ${path.basename(root)}: ${c.AGREED} agreed · ${c.DISAGREED} disagreed · ${c.OPEN} open · ${c.NEEDS_REVIEW} need review`,
      '',
      'Latest agreed:',
      ...turns.filter(t => t.status === 'AGREED').slice(-10).map(t => `  ✓ ${preview(t.prompt, 90)}`),
    ];
    console.log(lines.join('\n'));
    return;
  }
  if (cmd === 'pdf' || cmd === 'docx' || cmd === 'md') {
    const res = await exportReport(turns, root, cmd as ReportFormat);
    console.log(`Report saved: ${res.file} (${res.agreed} agreed answers, 0 AI tokens)`);
    return;
  }
  console.log('Usage: node cli.js summary|pdf|docx|md [projectRoot]');
  process.exit(2);
}

main().catch(err => {
  console.error(`CodeRoof error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
