// The result as text for the terminal and the chat.

import { preview } from '../ledgerOps';
import { Turn } from '../types';
import { labelsOnly } from './claims';
import { count } from './index';
import { visible } from './text';
import { Proof, VerifyRun } from './types';

const shown = labelsOnly;
const MARK = { supported: '✅ Supported   ', wrong: '❌ Wrong       ', unknown: '❓ Cannot check' } as const;
export const proofText = (p: Proof) => `${p.file ? p.file + (p.line ? `:${p.line}` : '') + '  ' : ''}${p.text}`;

export function renderRun(run: VerifyRun, turn: Turn, opts: { trace?: boolean } = {}): string {
  const out = [`CodeRoof Verifier: "${preview(turn.prompt, 60)}" (answer of ${turn.timestamp.slice(0, 16).replace('T', ' ')} UTC)`, ''];
  if (!run.results.length) {
    out.push('Nothing to check: this answer does not say that something was done in your project.');
  } else {
    // Worst first: that is what the user needs to see.
    for (const v of ['wrong', 'unknown', 'supported'] as const) for (const r of run.results.filter(x => x.verdict === v)) {
      const what = r.claim.name ? ` [${r.claim.method && r.claim.method !== 'removed' ? r.claim.method + ' ' : ''}${r.claim.name}]` : '';
      out.push(`${MARK[v]}${r.by === 'ai' && v !== 'unknown' ? ' (AI)' : ''} "${preview(shown(r.claim.text), 110)}"${what}`, `      ${r.reason}`);
      for (const p of r.proof.slice(0, 2)) out.push(`      ${v === 'unknown' ? 'Seen: ' : 'Proof:'} ${proofText(p)}`);
      out.push('');
    }
    const c = count(run.results);
    if (run.conflicts.length) out.push('Your earlier decisions:', ...run.conflicts.map(x => `⚠️ You agreed on ${x.agreed} (${x.about}). This answer uses ${x.said}: "${preview(shown(x.claimText), 80)}"`), '');
    out.push(`${run.results.length} claims: ${c.supported} supported, ${c.wrong} wrong, ${c.unknown} cannot check   (${(run.ms / 1000).toFixed(1)} s, ${run.mode === 'ai' ? `${run.aiRequests} AI requests to ${run.model ?? 'no model'}` : 'without AI, nothing was sent'})`);
    if (run.stopped) out.push(`The AI part stopped early: ${run.stopped} Open claims stay "cannot check".`);
    out.push(`Checked against your files as they are now.${run.mode === 'ai' ? ' Verdicts marked (AI) were read by an AI. The place was confirmed, but the AI can still be wrong.' : ' "Supported" means the named thing exists, not that it works well.'} You decide.`);
  }
  if (opts.trace) out.push('', 'Steps:', ...run.steps.map((s, i) => `  ${i + 1}. ${s.name}  ${s.ms} ms  ${Object.entries(s.info).map(([k, v]) => `${k}=${v}`).join(' ')}`));
  return visible(out.join('\n'));
}
