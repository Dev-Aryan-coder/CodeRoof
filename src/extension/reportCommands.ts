// Export PDF / Word / Markdown — 0 AI tokens.

import * as vscode from 'vscode';
import { exportReport, ReportFormat } from '../core/reports/export';
import { LedgerService } from './ledgerService';

const LABEL: Record<ReportFormat, string> = { pdf: 'PDF', docx: 'Word', md: 'Markdown' };

export function registerReportCommands(
  context: vscode.ExtensionContext, ledger: () => LedgerService | undefined, log: (m: string) => void,
) {
  const run = async (format: ReportFormat) => {
    const l = ledger();
    if (!l) {
      vscode.window.showWarningMessage('CodeRoof: project not connected.');
      return;
    }
    const outDir = vscode.workspace.getConfiguration('coderoof').get<string>('reports.outputDir', 'coderoof-reports');
    try {
      const res = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `CodeRoof: building ${LABEL[format]} report…` },
        () => exportReport(l.turns(), l.root, format, outDir),
      );
      log(`${LABEL[format]} report: ${res.file} (${res.agreed} agreed answers)`);
      const msg = res.agreed === 0
        ? `CodeRoof: ${LABEL[format]} report saved, but it has no agreed answers yet — mark some with ✓ Agree.`
        : `CodeRoof: ${LABEL[format]} report updated — ${res.agreed} agreed answer(s), 0 AI tokens.` +
          (res.lockedFallback ? ' (The old file was open, so a dated copy was saved.)' : '');
      const pick = await vscode.window.showInformationMessage(msg, 'Open', 'Show in Folder');
      const uri = vscode.Uri.file(res.file);
      if (pick === 'Open') {
        if (format === 'md') await vscode.window.showTextDocument(uri);
        else await vscode.env.openExternal(uri); // default PDF viewer / Word
      }
      if (pick === 'Show in Folder') await vscode.commands.executeCommand('revealFileInOS', uri);
    } catch (err) {
      log(`Report failed: ${err instanceof Error ? err.stack : String(err)}`);
      vscode.window.showErrorMessage(`CodeRoof: could not build the ${LABEL[format]} report — ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('coderoof.exportPdf', () => run('pdf')),
    vscode.commands.registerCommand('coderoof.exportWord', () => run('docx')),
    vscode.commands.registerCommand('coderoof.exportMarkdown', () => run('md')),
    vscode.commands.registerCommand('coderoof.exportReport', async () => {
      const pick = await vscode.window.showQuickPick([
        { label: '$(file-pdf) PDF', format: 'pdf' as const },
        { label: '$(file) Word (.docx)', format: 'docx' as const },
        { label: '$(markdown) Markdown', format: 'md' as const },
      ], { title: 'CodeRoof: export agreed answers (0 AI tokens)' });
      if (pick) await run(pick.format);
    }),
  );
}
