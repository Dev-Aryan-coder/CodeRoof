// What goes into a report. RULE: only current AGREED answers, verbatim. Everything else is at most a title in the appendix.

import { countByStatus, StatusCounts } from '../ledgerOps';
import { Turn } from '../types';

export interface ReportItem {
  prompt: string;
  answer: string;   // verbatim
  timestamp: string;
  model: string | null;
  note: string | null;
}

export interface ReportSection { topic: string; items: ReportItem[] }

export interface ReportModel {
  projectName: string;
  generatedAt: string;
  from: string | null;
  to: string | null;
  counts: StatusCounts;
  agreedCount: number;
  tokens: { input: number; output: number };
  sections: ReportSection[];
  /** Titles only — these answers are NOT in the report body. */
  openTitles: string[];
  reviewTitles: string[];
}

export function topicLabel(topic: string | null): string {
  if (!topic) return 'General';
  return topic.split(/[-_\s]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
}

const byTime = (a: Turn, b: Turn) => a.timestamp.localeCompare(b.timestamp) || a.stepIndex - b.stepIndex;

export function buildReportModel(turns: readonly Turn[], projectName: string, now = new Date()): ReportModel {
  const sorted = [...turns].sort(byTime);
  const agreed = sorted.filter(t => t.status === 'AGREED');

  // Group by topic, sections ordered by their first agreed answer.
  const sections = new Map<string, ReportItem[]>();
  for (const t of agreed) {
    const key = topicLabel(t.topic);
    if (!sections.has(key)) sections.set(key, []);
    sections.get(key)!.push({ prompt: t.prompt, answer: t.answer, timestamp: t.timestamp, model: t.model, note: t.note });
  }

  return {
    projectName,
    generatedAt: now.toISOString(),
    from: sorted[0]?.timestamp ?? null,
    to: sorted.at(-1)?.timestamp ?? null,
    counts: countByStatus(turns),
    agreedCount: agreed.length,
    tokens: {
      input: turns.reduce((s, t) => s + t.inputTokens, 0),
      output: turns.reduce((s, t) => s + t.outputTokens, 0),
    },
    sections: [...sections].map(([topic, items]) => ({ topic, items })),
    openTitles: sorted.filter(t => t.status === 'OPEN').map(t => t.prompt),
    reviewTitles: sorted.filter(t => t.status === 'NEEDS_REVIEW').map(t => t.prompt),
  };
}

export const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '—');

/** Markdown export: the agreed answers exactly as the AI wrote them (they already are Markdown). */
export function renderMarkdownReport(m: ReportModel): string {
  const out: string[] = [
    `# CodeRoof Report — ${m.projectName}`,
    '',
    `Generated ${fmtDate(m.generatedAt)} · chats from ${fmtDate(m.from)} to ${fmtDate(m.to)}`,
    '',
    `**${m.counts.AGREED} agreed** · ${m.counts.DISAGREED} disagreed · ${m.counts.OPEN} open · ${m.counts.NEEDS_REVIEW} need review` +
      (m.counts.SUPERSEDED ? ` · ${m.counts.SUPERSEDED} superseded` : ''),
    '',
    '> Only answers you **agreed** with are included, word-for-word. Built with 0 AI tokens.',
    '',
  ];
  if (m.agreedCount === 0) out.push('_No agreed answers yet._', '');
  for (const s of m.sections) {
    out.push(`## ${s.topic}`, '');
    for (const it of s.items) {
      out.push(`### ${it.prompt.replace(/\n+/g, ' ')}`, '');
      out.push(`_${fmtDate(it.timestamp)}${it.model ? ` · ${it.model}` : ''}_`, '');
      if (it.note) out.push(`> **Your note:** ${it.note}`, '');
      out.push(it.answer, '', '---', '');
    }
  }
  if (m.openTitles.length || m.reviewTitles.length) {
    out.push('## Not in this report yet', '');
    for (const t of m.reviewTitles) out.push(`- ? (needs review) ${t.replace(/\n+/g, ' ')}`);
    for (const t of m.openTitles) out.push(`- ○ (open) ${t.replace(/\n+/g, ' ')}`);
    out.push('');
  }
  return out.join('\n');
}
