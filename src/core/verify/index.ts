// One check from start to end: claims → own checks → (AI agent) → gate → verdicts.
// Without an AI nothing leaves the computer, except the optional trace (names and numbers only).

import * as crypto from 'crypto';
import { Span, Tracer, nullTracer } from '../telemetry';
import { preview } from '../ledgerOps';
import { TurnFile } from '../codeStore';
import { Turn } from '../types';
import { AiClient, AiConfig, AiSent, isLocal } from './ai';
import { RunStep, runAgent } from './agent';
import { ONLY_YOU, aboutHere, extractClaims, fromTheWeb, labelsOnly } from './claims';
import { Changes } from './changes';
import { checkClaim, wordsOf } from './gate';
import { OwnAiClient } from './ownAi';
import { PROMPT_VERSION } from './prompt';
import { Found, findBrokenCalls, findShortcuts } from './shortcuts';
import { oneLine } from './text';
import { ProjectTools, TestRun, checkDecisions } from './tools';
import { ClaimResult, Conflict, Step, Verification, VerifyRun } from './types';

export interface VerifyOptions {
  tracer?: Tracer;
  /** Without it, no AI is used. */
  ai?: AiConfig | null;
  /** Asked before the project's own tests are started. Without it they never run. */
  approveTests?: (command: string) => Promise<boolean>;
  /** Called for every request to the AI, before it is sent. */
  onSend?: (s: AiSent) => void;
  /** All recorded answers: the memory of earlier decisions. */
  turns?: readonly Turn[];
  /** Old and new code of the files that this answer changed. null = not known. */
  files?: readonly TurnFile[] | null;
  /** `files` holds every single change, also those made by commands. Only true when somebody compared the whole project. */
  allFilesKnown?: boolean;
  /** Files that earlier answers of the same chat wrote. null = not known. */
  earlier?: readonly string[] | null;
  /** Result of the project's tests, when the caller ran them already. */
  tests?: TestRun;
  /** Results of an earlier check of the same answer. What is decided stays, only the rest is asked. */
  before?: readonly ClaimResult[];
  maxMs?: number;
  testTimeoutMs?: number;
  fetchFn?: typeof fetch;
}

export const count = (r: readonly ClaimResult[]) => ({
  supported: r.filter(x => x.verdict === 'supported').length,
  wrong: r.filter(x => x.verdict === 'wrong').length,
  unknown: r.filter(x => x.verdict === 'unknown').length,
});

export async function verifyAnswer(root: string, turn: Turn, opts: VerifyOptions = {}): Promise<VerifyRun> {
  const started = Date.now(), steps: Step[] = [], tracer = opts.tracer ?? nullTracer;
  const run = tracer.start('coderoof.verify', 'AGENT');
  run.content(turn.answer);
  const step: RunStep = async (name, kind, fn) => {
    const span: Span = run.child(name, kind), t = Date.now();
    try {
      const { value, info } = await fn((i, o) => span.content(i, o));
      span.set(info);
      // The names that Future AGI knows, so that its page can show model and tokens.
      if (kind === 'LLM') span.set({ 'gen_ai.request.model': String(info.model ?? ''), 'gen_ai.usage.input_tokens': Number(info.tokensIn) || 0, 'gen_ai.usage.output_tokens': Number(info.tokensOut) || 0, 'gen_ai.usage.total_tokens': (Number(info.tokensIn) || 0) + (Number(info.tokensOut) || 0) });
      steps.push({ name, ms: Date.now() - t, info });
      return value;
    } catch (e) {
      span.set({ failed: true });
      steps.push({ name, ms: Date.now() - t, info: { failed: true } });
      throw e;
    } finally { span.end(); }
  };

  try {
    const tools = new ProjectTools(root, opts.files ? new Changes(opts.files, Date.parse(turn.timestamp), opts.allFilesKnown, opts.earlier ?? null) : null);
    const claims = await step('verify.claims', 'CHAIN', async content => {
      const value = opts.before?.map(r => r.claim) ?? extractClaims(turn.answer, { root: tools.root, wrote: !!opts.files?.length });
      content(turn.answer, value.map(c => `${c.id} ${c.kind}: ${c.text}`).join('\n'));
      return { value, info: { claims: value.length } };
    });

    const { words, everywhere } = wordsOf(claims);
    await step('verify.search', 'TOOL', async () => { await tools.warm(words, everywhere); if (claims.some(c => c.file)) await tools.learnNames(); return { value: null, info: { words: words.length + everywhere.length, files: tools.list().files.length } }; });

    let tests: TestRun | undefined = opts.tests;
    if (!tests && opts.approveTests && claims.some(c => c.kind === 'tests')) {
      tests = await step('verify.tests', 'TOOL', async () => {
        const value = await tools.runTests(opts.approveTests!, opts.testTimeoutMs);
        return { value, info: { ran: value.ran, passed: value.ran && value.ok } };
      });
    }

    // Nothing was changed, and the answer tells about pages on the web: then a sentence that does not fit our files is no lie.
    const web = opts.files?.length === 0 && fromTheWeb(turn.answer);
    let results: ClaimResult[] = [];
    for (const claim of claims) {
      const known = opts.before?.find(r => r.claim === claim);
      if (known && known.verdict !== 'unknown') { results.push(known); continue; }
      results.push(await step('verify.check', 'GUARDRAIL', async content => {
      let value: ClaimResult;
      try { value = checkClaim(claim, tools, tests); } catch (e) {
        // A broken file must never turn into a verdict.
        value = { claim, verdict: 'unknown', reason: `The check failed (${(e as NodeJS.ErrnoException).code ?? 'error'}).`, proof: [], by: 'program' };
      }
      if (web && value.verdict === 'wrong' && !['tests', 'untouched', 'only'].includes(claim.kind) && !aboutHere(claim.text)) value = { claim, verdict: 'unknown', reason: 'This answer tells what it read on the web and changed no file. The sentence is probably not about your project.', proof: [], by: 'program' };
      content(claim.text, `${value.verdict}: ${value.reason}\n${value.proof.map(p => `${p.file ?? ''}:${p.line ?? ''} ${p.text}`).join('\n')}`);
      return { value, info: { id: claim.id, kind: claim.kind, verdict: value.verdict, proofs: value.proof.length } };
      }));
    }

    // What the answer does not talk about: unfinished places, and calls that nobody answers. A failure here never stops the check.
    const found = opts.before ? [] : await step('verify.newcode', 'TOOL', async () => {
      const value: Found[] = [];
      for (const look of [findShortcuts, findBrokenCalls]) { try { value.push(...look(tools) ?? []); } catch { /* an unusual file */ } }
      return { value, info: { found: value.length } };
    });

    let model: string | null = null, aiRequests = 0, toolCalls = 0, stopped: string | null = null;
    if (opts.ai) {
      const until = Date.now() + (opts.maxMs ?? (isLocal(opts.ai) ? 600_000 : opts.ai.cli ? 400_000 : 150_000));
      const ai = opts.ai.cli ? new OwnAiClient(opts.ai, until, opts.onSend) : new AiClient(opts.ai, until, opts.onSend, opts.fetchFn);
      const out = await runAgent({ answer: turn.answer, results, tools, ai, step });
      ({ results, toolCalls, stopped } = out);
      aiRequests = ai.requests; model = [...ai.used].join(' + ') || ai.model || null;
    }

    for (const r of results) if (r.verdict === 'unknown' && !r.claim.file && !r.votes && !/`/.test(r.claim.text) && ONLY_YOU.test(r.claim.text)) { r.yours = true; delete r.lean; r.reason = 'No code can prove this sentence. Try it, or measure it.'; }
    const conflicts = opts.turns ? checkDecisions(results.map(r => r.claim), opts.turns, turn) : [];
    const c = count(results);
    await step('verify.decision', 'CHAIN', async () => ({ value: null, info: { ...c, conflicts: conflicts.length } }));
    run.set({ mode: opts.ai ? 'ai' : 'offline', ...(model ? { model, prompt: PROMPT_VERSION } : {}), claims: results.length, changed: opts.files?.length ?? 0, ...c, aiRequests, toolCalls, finished: !stopped });
    run.content(undefined, `${c.supported} supported, ${c.wrong} wrong, ${c.unknown} cannot check`);
    return { id: crypto.randomUUID(), turnId: turn.id, at: new Date().toISOString(), results, steps, conflicts, found, mode: opts.ai ? 'ai' : 'offline', model, aiRequests, toolCalls, stopped, ms: Date.now() - started };
  } finally { run.end(); }
}

/** One sentence for people. */
export const conflictText = (x: Conflict) => `You agreed on ${x.agreed} (${x.about}) earlier. This answer uses ${x.said}: "${preview(oneLine(labelsOnly(x.claimText)), 100)}"`;

/** What is kept with the answer in the ledger. The status of the answer is not touched: the user decides. */
export function summarize(run: VerifyRun): Verification {
  return {
    at: run.at, mode: run.mode, ...count(run.results), ...(run.found.length ? { found: run.found } : {}), ...(run.conflicts.length ? { conflicts: run.conflicts.map(conflictText) } : {}),
    results: run.results.map(r => ({ text: preview(oneLine(labelsOnly(r.claim.text)), 200), verdict: r.verdict, reason: preview(oneLine(r.reason), 200), proof: r.proof[0] ? preview(oneLine(`${r.proof[0].file ? r.proof[0].file + (r.proof[0].line ? `:${r.proof[0].line}` : '') + '  ' : ''}${r.proof[0].text}`), 200) : null, by: r.by, ...(r.lean ? { lean: r.lean } : {}), ...(r.yours ? { yours: true } : {}) })),
  };
}
