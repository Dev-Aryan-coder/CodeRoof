// Export PDF / Word / Markdown — 0 AI tokens.

import * as vscode from 'vscode';
import { exportReport, ReportFormat } from '../core/reports/export';
import { ReportVariant } from '../core/reports/model';
import { LedgerService } from './ledgerService';

const LABEL: Record<ReportFormat, string> = { pdf: 'PDF', docx: 'Word', md: 'Markdown' };

async function pickFormat(title: string): Promise<ReportFormat | undefined> {
  const pick = await vscode.window.showQuickPick([
    { label: '$(file-pdf) PDF', format: 'pdf' as const },
    { label: '$(file) Word (.docx)', format: 'docx' as const },
    { label: '$(markdown) Markdown', format: 'md' as const },
  ], { title });
  return pick?.format;
}

export function registerReportCommands(
  context: vscode.ExtensionContext, ledger: () => LedgerService | undefined, log: (m: string) => void,
) {
  const run = async (format: ReportFormat, variant: ReportVariant = 'main') => {
    const name = variant === 'code' ? 'Code Report' : 'report';
    const what = variant === 'code' ? 'code answer(s)' : 'agreed answer(s)';
    const l = ledger();
    if (!l) {
      vscode.window.showWarningMessage('CodeRoof: project not connected.');
      return;
    }
    const outDir = vscode.workspace.getConfiguration('coderoof').get<string>('reports.outputDir', 'coderoof-reports');
    try {
      const res = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `CodeRoof: building ${LABEL[format]} ${name}…` },
        () => exportReport(l.turns(), l.root, format, outDir, variant),
      );
      const count = variant === 'code' ? `${res.included} ${what} (${res.agreed} agreed)` : `${res.agreed} ${what}`;
      log(`${LABEL[format]} ${name}: ${res.file} (${count})`);
      const msg = res.included === 0
        ? (variant === 'code'
          ? `CodeRoof: ${LABEL[format]} ${name} saved, but there are no code answers yet — use /codeunderstand, /codereview or /codetest in chat.`
          : `CodeRoof: ${LABEL[format]} ${name} saved, but it has no ${what} yet — mark some with ✓ Agree.`)
        : `CodeRoof: ${LABEL[format]} ${name} updated — ${count}, 0 AI tokens.` +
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
      vscode.window.showErrorMessage(`CodeRoof: could not build the ${LABEL[format]} ${name} — ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('coderoof.exportPdf', () => run('pdf')),
    vscode.commands.registerCommand('coderoof.exportWord', () => run('docx')),
    vscode.commands.registerCommand('coderoof.exportMarkdown', () => run('md')),
    vscode.commands.registerCommand('coderoof.exportReport', async () => {
      const f = await pickFormat('CodeRoof: export agreed answers (0 AI tokens)');
      if (f) await run(f);
    }),
    vscode.commands.registerCommand('coderoof.exportCodeReport', async () => {
      const f = await pickFormat('CodeRoof: export all code explanations, reviews & test checks (0 AI tokens)');
      if (f) await run(f, 'code');
    }),
  );
}
