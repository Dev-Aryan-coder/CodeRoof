import * as vscode from 'vscode';
import { LedgerService } from '../ledgerService';

export class CodeRoofStatusBar implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  private sub?: vscode.Disposable;
  private ledger?: LedgerService;
  private classifierInfo = '';

  setClassifierInfo(text: string): void {
    this.classifierInfo = text;
    this.render();
  }

  constructor() {
    this.item.name = 'CodeRoof';
    this.render();
    this.item.show();
  }

  setLedger(ledger: LedgerService | undefined): void {
    this.sub?.dispose();
    this.ledger = ledger;
    this.sub = ledger?.onDidChange(() => this.render());
    this.render();
  }

  render(): void {
    const l = this.ledger;
    this.item.backgroundColor = undefined;
    if (!l) {
      this.item.text = '$(plug) CodeRoof: Connect';
      this.item.tooltip = 'CodeRoof is not recording this project. Click to connect.';
      this.item.command = 'coderoof.connect';
      return;
    }
    if (!l.recording) {
      this.item.text = '$(debug-pause) CodeRoof: Paused';
      this.item.tooltip = 'Recording is paused for this project. Click to resume.';
      this.item.command = 'coderoof.toggleRecording';
      this.item.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
      return;
    }
    const c = l.counts();
    const review = c.NEEDS_REVIEW + c.OPEN;
    this.item.text = `$(checklist) ${c.AGREED}✓ ${c.DISAGREED}✗ ${c.OPEN}○${c.NEEDS_REVIEW ? ` ${c.NEEDS_REVIEW}?` : ''}`;
    this.item.tooltip = new vscode.MarkdownString(
      `**CodeRoof** — recording\n\n` +
      `✓ Agreed: ${c.AGREED}  \n✗ Disagreed: ${c.DISAGREED}  \n○ Open: ${c.OPEN}  \n? Needs review: ${c.NEEDS_REVIEW}\n\n` +
      `Click to open the dashboard${review ? ` (${review} waiting for your decision)` : ''}.` +
      (this.classifierInfo ? `\n\nAuto-labelling: ${this.classifierInfo}` : '') +
      `\n\nShortcuts: Ctrl+Alt+A agree · Ctrl+Alt+R reject · Ctrl+Alt+O open`);
    this.item.command = 'coderoof.openDashboard';
  }

  dispose(): void {
    this.sub?.dispose();
    this.item.dispose();
  }
}
