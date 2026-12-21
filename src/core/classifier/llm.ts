// Level 2/3: an AI model through the OpenAI-compatible "chat completions" API.
// Talks to LM Studio or Ollama on this PC (CodeRoof AI in the cloud goes through src/core/cloud/client.ts).

import { sanitize } from '../sanitizer';
import { Verdict } from './types';

export interface LlmConfig {
  /** e.g. http://localhost:1234/v1 (LM Studio), http://localhost:11434/v1 (Ollama) */
  baseUrl: string;
  /** Empty = use the first model the server lists. */
  model: string;
  apiKey?: string;
  source: 'local';
  timeoutMs?: number;
}

type FetchFn = typeof fetch;

const SYSTEM = 'You label how a user reacted to an AI assistant\'s answer. Reply with ONE JSON object only, no other text.';

export function buildPrompt(previousAnswer: string, nextUserMessage: string): string {
  return [
    'AI ANSWER (code replaced by placeholders, may be cut):',
    '"""', sanitize(previousAnswer, 500), '"""',
    '',
    "USER'S NEXT MESSAGE:",
    '"""', sanitize(nextUserMessage, 300), '"""',
    '',
    'How did the user react to the AI answer?',
    '- AGREED: accepts it, thanks, confirms it works, or builds on it (asks for a next step that uses it).',
    '- DISAGREED: says it is wrong, reports an error with it, corrects it, asks to redo or simplify it.',
    '- OPEN: a new unrelated question, or not enough information to tell.',
    'Also give a short kebab-case topic (1-3 words) for what the AI answer is about.',
    'Return exactly: {"status":"AGREED|DISAGREED|OPEN","confidence":0.0-1.0,"reason":"max 12 words","topic":"kebab-case"}',
  ].join('\n');
}

/** Pulls the JSON verdict out of a model reply (handles ```json fences, <think> blocks, extra text). */
export function parseVerdict(text: string, source: Verdict['source']): Verdict | null {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const match = cleaned.match(/\{[\s\S]*?\}/);
  if (!match) return null;
  try {
    const o = JSON.parse(match[0]);
    const status = String(o.status ?? '').toUpperCase();
    if (status !== 'AGREED' && status !== 'DISAGREED' && status !== 'OPEN') return null;
    let confidence = Number(o.confidence);
    if (!Number.isFinite(confidence)) confidence = 0.5;
    confidence = Math.min(1, Math.max(0, confidence > 1 ? confidence / 100 : confidence));
    const topic = typeof o.topic === 'string'
      ? o.topic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || null
      : null;
    const reason = typeof o.reason === 'string' ? o.reason.slice(0, 120) : '';
    return { status, confidence, reason, topic, source };
  } catch {
    return null;
  }
}

function headers(cfg: LlmConfig): Record<string, string> {
  return { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) };
}

/** Lists models; also used as a "is the server running?" check. Returns null if unreachable. */
export async function listModels(cfg: LlmConfig, fetchFn: FetchFn = fetch): Promise<string[] | null> {
  try {
    const res = await fetchFn(`${cfg.baseUrl.replace(/\/$/, '')}/models`, {
      headers: headers(cfg), signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: { id?: string }[] };
    return (body.data ?? []).map(m => m.id).filter((x): x is string => typeof x === 'string');
  } catch {
    return null;
  }
}

export interface LlmCallResult {
  verdict: Verdict | null;
  /** HTTP status, or null if the request never got a response (server down, timeout). */
  httpStatus: number | null;
  /** Seconds to wait, from the Retry-After header (rate limits). */
  retryAfterSec: number | null;
}

/** Asks the model. Returns null on any failure (server down, timeout, bad JSON) — never throws. */
export async function classifyWithLlm(
  cfg: LlmConfig, previousAnswer: string, nextUserMessage: string, fetchFn: FetchFn = fetch,
): Promise<Verdict | null> {
  return (await callLlm(cfg, previousAnswer, nextUserMessage, fetchFn)).verdict;
}

/** Same as classifyWithLlm, but also tells WHY it failed. Never throws. */
export async function callLlm(
  cfg: LlmConfig, previousAnswer: string, nextUserMessage: string, fetchFn: FetchFn = fetch,
): Promise<LlmCallResult> {
  const fail = (httpStatus: number | null, retryAfterSec: number | null = null): LlmCallResult =>
    ({ verdict: null, httpStatus, retryAfterSec });
  try {
    let model = cfg.model;
    if (!model) {
      const models = await listModels(cfg, fetchFn);
      // Skip embedding models that LM Studio / Ollama also list.
      model = models?.find(m => !/embed/i.test(m)) ?? '';
      if (!model) return fail(null);
    }
    const res = await fetchFn(`${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: headers(cfg),
      signal: AbortSignal.timeout(cfg.timeoutMs ?? 20000),
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 400,
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: buildPrompt(previousAnswer, nextUserMessage) },
        ],
      }),
    });
    if (!res.ok) {
      const ra = Number(res.headers.get('retry-after'));
      return fail(res.status, Number.isFinite(ra) && ra > 0 ? ra : null);
    }
    const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    return { verdict: parseVerdict(body.choices?.[0]?.message?.content ?? '', cfg.source), httpStatus: res.status, retryAfterSec: null };
  } catch {
    return fail(null);
  }
}
