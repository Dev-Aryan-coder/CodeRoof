// Sidebar: turns grouped by status.

import * as vscode from 'vscode';
import { newestFirst, preview } from '../../core/ledgerOps';
import { Turn, TurnStatus } from '../../core/types';
import { LedgerService } from '../ledgerService';
import { relativeTime, STATUS_LABEL, STATUS_ORDER, statusIcon, turnTooltip } from './present';

export class GroupItem extends vscode.TreeItem {
  constructor(readonly status: TurnStatus, count: number) {
    const expanded = status === 'NEEDS_REVIEW' || status === 'OPEN' || status === 'AGREED';
    super(STATUS_LABEL[status], count === 0
      ? vscode.TreeItemCollapsibleState.None
      : expanded ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
    this.description = String(count);
    this.iconPath = statusIcon(status);
    this.contextValue = 'coderoof.group';
    this.id = `group:${status}`;
  }
}

export class TurnItem extends vscode.TreeItem {
  constructor(readonly turn: Turn) {
    super(preview(turn.prompt, 60) || '(empty message)', vscode.TreeItemCollapsibleState.None);
    this.id = turn.id;
    this.description = `${relativeTime(turn.timestamp)}${turn.note ? ' · 📝' : ''}`;
    this.tooltip = turnTooltip(turn);
    // Code commands (/codereview …) get a code icon in the status colour.
    const icon = statusIcon(turn.status);
    this.iconPath = turn.kind ? new vscode.ThemeIcon('code', icon.color) : icon;
    if (turn.kind) this.description = `${turn.kind} · ${this.description}`;
    this.contextValue = 'coderoof.turn';
    this.command = { command: 'coderoof.viewTurn', title: 'View', arguments: [this] };
  }
}

type Node = GroupItem | TurnItem;

export class LedgerTreeProvider implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  private ledger?: LedgerService;
  private sub?: vscode.Disposable;
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  setLedger(ledger: LedgerService | undefined): void {
    this.sub?.dispose();
    this.ledger = ledger;
    this.sub = ledger?.onDidChange(() => this.changed.fire());
    this.changed.fire();
  }

  refresh(): void { this.changed.fire(); }

  getTreeItem(n: Node): vscode.TreeItem { return n; }

  getChildren(n?: Node): Node[] {
    if (!this.ledger) return []; // the "Connect Project" welcome view shows instead
    const turns = this.ledger.turns();
    if (!n) {
      if (turns.length === 0) return [];
      return STATUS_ORDER
        .map(s => new GroupItem(s, turns.filter(t => t.status === s).length))
        .filter(g => g.status !== 'SUPERSEDED' || g.description !== '0');
    }
    if (n instanceof GroupItem) {
      return newestFirst(turns.filter(t => t.status === n.status)).map(t => new TurnItem(t));
    }
    return [];
  }

  dispose(): void {
    this.sub?.dispose();
    this.changed.dispose();
  }
}
