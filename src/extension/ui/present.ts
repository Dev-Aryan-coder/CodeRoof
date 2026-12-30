// Shared labels/icons so the sidebar, status bar and pickers look the same.

import { deepMarkdown } from '../../core/verify/deep';
import { KINDS, LABEL, kindOf, stillReading, sumUp } from '../../core/verify/label';
import { repairPrompt } from '../../core/verify/repair';
import * as vscode from 'vscode';
import { Turn, TurnStatus } from '../../core/types';

export const STATUS_ORDER: TurnStatus[] = ['NEEDS_REVIEW', 'OPEN', 'AGREED', 'DISAGREED', 'SUPERSEDED'];

export const STATUS_LABEL: Record<TurnStatus, string> = {
  NEEDS_REVIEW: 'Needs Review',
  OPEN: 'Open',
  AGREED: 'Agreed',
  DISAGREED: 'Disagreed',
  SUPERSEDED: 'Superseded',
};

export const STATUS_SYMBOL: Record<TurnStatus, string> = {
  AGREED: '✓',
  DISAGREED: '✗',
  OPEN: '○',
  NEEDS_REVIEW: '?',
  SUPERSEDED: '↺',
};

export function statusIcon(s: TurnStatus): vscode.ThemeIcon {
  switch (s) {
    case 'AGREED': return new vscode.ThemeIcon('pass', new vscode.ThemeColor('testing.iconPassed'));
    case 'DISAGREED': return new vscode.ThemeIcon('error', new vscode.ThemeColor('testing.iconFailed'));
    case 'NEEDS_REVIEW': return new vscode.ThemeIcon('question', new vscode.ThemeColor('editorWarning.foreground'));
    case 'SUPERSEDED': return new vscode.ThemeIcon('history');
    default: return new vscode.ThemeIcon('circle-outline');
  }
}

function relativeTime(iso: string, now = Date.now()): string {
  const s = Math.round((now - new Date(iso).getTime()) / 1000);
  if (!isFinite(s)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return '';
}

/** "5m ago · 2:35 PM", and with the date when it was not today. The dashboard has the same (`when` in dashboard.js). */
export function whenText(iso: string, now = Date.now()): string {
  const d = new Date(iso), today = new Date(now);
  if (isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const day = d.toDateString() === today.toDateString() ? '' : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) })}, `;
  return [relativeTime(iso, now), day + time].filter(Boolean).join(' · ');
}

export function turnTooltip(t: Turn): vscode.MarkdownString {
  const md = new vscode.MarkdownString(undefined, true);
  md.appendMarkdown(`**${STATUS_SYMBOL[t.status]} ${STATUS_LABEL[t.status]}**`);
  md.appendMarkdown(` · ${new Date(t.timestamp).toLocaleString()} · ${t.outputTokens} output tokens\n\n`);
  md.appendMarkdown('**You:** ');
  md.appendText(t.prompt.slice(0, 300));
  md.appendMarkdown('\n\n**AI:** ');
  md.appendText(t.answer.slice(0, 500) + (t.answer.length > 500 ? '…' : ''));
  if (t.note) {
    md.appendMarkdown('\n\n**Note:** ');
    md.appendText(t.note);
  }
  return md;
}

/** Full turn as Markdown for the read-only viewer. Answer is shown verbatim. */
/** The last check of the Verifier, worst first. */
function verificationLines(t: Turn): string[] {
  const v = t.verification;
  if (!v) return [];
  // A list, not a table: the editor shows this page as plain text.
  const item = (r: (typeof v.results)[number]) => {
    const k = kindOf(r), sure = r.verdict !== 'unknown';
    return [`- ${LABEL[k].mark} ${LABEL[k].text}${r.by === 'ai' && sure ? ' (AI)' : ''}: ${r.text}`, `  - Why: ${r.reason}`, ...(r.proof ? [`  - ${sure ? 'Proof' : 'Look here'}: ${r.proof}`] : [])];
  };
  return [
    '', '## CodeRoof Verifier', '',
    ...(stillReading(v) ? ['⏳ **First result. Your Antigravity AI is still reading the open points.** This page changes by itself, usually after 1 to 3 minutes.', ''] : []),
    `${sumUp(v.results, ' · ')} · checked ${new Date(v.at).toLocaleString()}${v.mode === 'ai' ? ' with AI' : ' without AI'}`, '',
    ...(v.conflicts?.length ? ['### Your earlier decisions', '', ...v.conflicts.map(c => `- ⚠️ ${c}`), ''] : []),
    ...(v.found?.length ? ['### Look at this new code', '', ...v.found.flatMap(f => [`- 🚧 ${f.file}:${f.line}: ${f.what}`, `  - ${f.code}`, ...(f.note ? [`  - The address stands in ${f.note}`] : [])]), '', 'Found by a program, not by an AI. If you wanted it like this, everything is fine.', ''] : []),
    ...(v.results.length ? KINDS.flatMap(k => v.results.filter(r => kindOf(r) === k).flatMap(item)) : ['Nothing to check in this answer.']),
    '', '"True" and "Wrong" have a proof in your code. "Probably" has none: it is what an AI thinks after reading the code. "True" is not a promise that the code works well. You decide.',
  ];
}

/** The message for the chat, ready to copy. */
function repairLines(t: Turn): string[] {
  const p = repairPrompt(t);
  return p ? ['', '## Ready message for your AI', '', 'The button "Copy repair prompt" in the dashboard copies it and goes to the chat.', '', '~~~~text', p, '~~~~'] : [];
}

export function turnMarkdown(t: Turn, answer = t.answer): string {
  return [
    `# ${STATUS_SYMBOL[t.status]} ${STATUS_LABEL[t.status]}`,
    '',
    `- **Time:** ${new Date(t.timestamp).toLocaleString()}`,
    `- **Model:** ${t.model ?? 'unknown'} · **Tokens:** ${t.inputTokens} in / ${t.outputTokens} out · **Tool calls:** ${t.toolCalls}`,
    `- **Decided by:** ${t.source === 'evidence' && t.evidence ? `your code — found in ${t.evidence.file}${t.evidence.removedAt ? ', then removed' : ''}` : t.source}${t.note ? ` · **Note:** ${t.note}` : ''}`,
    ...(t.deep ? (stillReading(t.deep) ? ['', '## Deep check', '', '⏳ **Your Antigravity AI is playing real situations through the code.** This page changes by itself, usually after 1 to 3 minutes.'] : t.deep.reading ? [] : deepMarkdown(t.deep)) : []),
    ...verificationLines(t),
    ...repairLines(t),
    '',
    '## You asked',
    '',
    t.prompt,
    '',
    answer === t.answer ? '## AI answered (verbatim)' : '## AI answered (its own words, with the code from your files)',
    '',
    answer,
    '',
  ].join('\n');
}
