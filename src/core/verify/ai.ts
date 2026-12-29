// Talks to AI models through the "chat completions" API (Groq, OpenRouter, Ollama, LM Studio …). No other place sends anything.

import { redactSecrets } from '../sanitizer';

export interface AiConfig {
  baseUrl: string;
  /** Empty = first model that a local server lists. */
  model: string;
  /** Second reader. Also takes over when the first model is used up, and the other way round. */
  second?: string;
  apiKey?: string;
  /** The program of the user's own AI (Antigravity). Then no key and no address are used. */
  cli?: string;
  /** Another service that takes over when this one is used up or down. */
  backup?: AiConfig;
}

export const GROQ: Omit<AiConfig, 'apiKey'> = { baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', second: 'openai/gpt-oss-20b' };
/**
 * A free model that also has a provider without data retention (looked up 2026-12-26 at /api/v1/endpoints/zdr). Most free models have none.
 * Free: 20 requests a minute, 50 a day, 1000 a day after buying 10 credits once.
 * No other second reader is set: the good ones cost money, and nothing is spent without the user choosing it (CODEROOF_AI_SECOND).
 */
export const OPENROUTER: Omit<AiConfig, 'apiKey'> = { baseUrl: 'https://openrouter.ai/api/v1', model: 'z-ai/glm-5.3:free' };

export function hostOf(cfg: Pick<AiConfig, 'baseUrl'>): string {
  try { return new URL(cfg.baseUrl).hostname; } catch { return ''; }
}
/** Does the text stay on this computer? */
export const isLocalHost = (host: string) => /^(localhost|127(?:\.\d+){3}|\[?::1\]?)$/i.test(host);
/** This service and its backups. */
export const services = (cfg: AiConfig): AiConfig[] => [cfg, ...(cfg.backup ? services(cfg.backup) : [])];
export const isLocal = (cfg: AiConfig) => services(cfg).every(s => isLocalHost(hostOf(s)));
const isOpenRouter = (cfg: AiConfig) => /(^|\.)openrouter\.ai$/i.test(hostOf(cfg));

/** Groq first when both keys are there, because it was measured. `first` changes that. */
export function aiFromKeys(keys: { groq?: string; openrouter?: string }, opts: { first?: string; model?: string; second?: string } = {}): AiConfig | null {
  const list = [keys.groq ? { ...GROQ, apiKey: keys.groq } : null, keys.openrouter ? { ...OPENROUTER, apiKey: keys.openrouter } : null].filter((x): x is typeof GROQ & { apiKey: string } => !!x);
  if (/^openrouter$/i.test(opts.first ?? '')) list.reverse();
  if (!list.length) return null;
  const [main, backup] = list;
  return { ...main, model: opts.model || main.model, second: opts.second || main.second, ...(backup ? { backup } : {}) };
}

/** From the environment: CODEROOF_AI_URL + CODEROOF_AI_MODEL, or GROQ_API_KEY and/or OPENROUTER_API_KEY. null = no AI. */
export function aiFromEnv(env: NodeJS.ProcessEnv = process.env): AiConfig | null {
  if (env.CODEROOF_AI_URL) {
    const cfg = { baseUrl: env.CODEROOF_AI_URL, model: env.CODEROOF_AI_MODEL ?? '', second: env.CODEROOF_AI_SECOND || undefined, apiKey: env.CODEROOF_AI_KEY };
    // A key never travels unencrypted, except to this computer.
    return /^https:\/\//i.test(cfg.baseUrl) || isLocal(cfg) ? cfg : null;
  }
  return aiFromKeys({ groq: env.GROQ_API_KEY, openrouter: env.OPENROUTER_API_KEY }, { first: env.CODEROOF_AI_PROVIDER, model: env.CODEROOF_AI_MODEL, second: env.CODEROOF_AI_SECOND });
}

export class AiError extends Error {}
/** This model cannot help now. `gone` = do not ask it again in this run. */
class NextModel extends Error { constructor(why: string, readonly gone: boolean) { super(why); } }

export interface AiSent { model: string; host: string; /** Exactly what is sent. */ text: string; what: string }
interface Route { cfg: AiConfig; model: string }
interface Reply { usage?: { prompt_tokens?: number; completion_tokens?: number }; error?: { code?: string | number; message?: string; failed_generation?: string }; choices?: { message?: { content?: string }; error?: { code?: string | number } }[] }

/** Whoever answers our questions. */
export interface Asker {
  requests: number;
  last: { model: string; tokensIn: number; tokensOut: number };
  readonly used: Set<string>;
  readonly model: string;
  /** Can read a lot at once. */
  readonly roomy?: boolean;
  ask(what: string, system: string, user: string, opts?: { maxTokens?: number; second?: boolean }): Promise<Record<string, unknown>>;
}

export class AiClient implements Asker {
  requests = 0;
  /** Who gave the last answer, and what it cost in tokens (all tries together). For the trace. */
  last = { model: '', tokensIn: 0, tokensOut: 0 };
  /** Models that really answered in this run. */
  readonly used = new Set<string>();
  private readonly gone = new Set<string>();
  model: string;
  constructor(private readonly cfg: AiConfig, private readonly deadline: number, private readonly onSend: (s: AiSent) => void = () => {}, private readonly fetchFn: typeof fetch = fetch) { this.model = cfg.model; }

  private headers(cfg: AiConfig) { return { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) }; }
  private url(cfg: AiConfig, end: string) { return `${cfg.baseUrl.replace(/\/$/, '')}/${end}`; }
  timeLeft() { return this.deadline - Date.now(); }

  private async pickModel(): Promise<void> {
    if (this.model) return;
    try {
      const r = await this.fetchFn(this.url(this.cfg, 'models'), { headers: this.headers(this.cfg), signal: AbortSignal.timeout(4000) });
      const list = ((await r.json()) as { data?: { id?: string }[] }).data ?? [];
      this.model = list.map(m => m.id ?? '').find(m => m && !/embed/i.test(m)) ?? '';
    } catch { /* handled below */ }
    if (!this.model) throw new AiError('The AI server does not answer.');
  }

  /** One question, one JSON object. Goes on to the next model when one is used up or down. Throws AiError with a reason that people understand. */
  async ask(what: string, system: string, user: string, opts: { maxTokens?: number; second?: boolean } = {}): Promise<Record<string, unknown>> {
    this.last = { model: '', tokensIn: 0, tokensOut: 0 };
    await this.pickModel();
    const routes: Route[] = services(this.cfg).flatMap((cfg, i) => {
      const main = i ? cfg.model : this.model, both = [...new Set([main, cfg.second ?? main])];
      return (opts.second ? both.reverse() : both).map(model => ({ cfg, model }));
    });
    let why = 'The limit of the AI is used up for now.';
    for (const r of routes) {
      const key = `${hostOf(r.cfg)} ${r.model}`;
      if (this.gone.has(key)) continue;
      try {
        const o = await this.askOne(r, what, system, user, opts.maxTokens ?? 2000);
        this.used.add(r.model);
        return o;
      } catch (e) {
        if (!(e instanceof NextModel)) throw e;
        why = e.message;
        if (e.gone) this.gone.add(key);
      }
    }
    throw new AiError(why);
  }

  private async askOne({ cfg, model }: Route, what: string, system: string, user: string, maxTokens: number): Promise<Record<string, unknown>> {
    // Last line of defence: whatever the caller did, secrets are masked here again.
    const messages = [{ role: 'system', content: system }, { role: 'user', content: redactSecrets(user) }];
    const router = isOpenRouter(cfg);
    let plain = false, waits = 0;
    this.last.model = model;
    for (let attempt = 0; ; attempt++) {
      const left = this.timeLeft();
      if (left < 2000) throw new AiError('The time was over.');
      this.requests++;
      this.onSend({ model, host: hostOf(cfg), text: messages[1].content, what });
      let res: Response, body: Reply;
      try {
        res = await this.fetchFn(this.url(cfg, 'chat/completions'), {
          method: 'POST', headers: this.headers(cfg), signal: AbortSignal.timeout(Math.min(left, 120_000)),
          // Thinking counts as output at OpenRouter, so there it needs more room.
          body: JSON.stringify({ model, temperature: 0, max_tokens: router ? maxTokens + 4000 : maxTokens, messages,
            // Groq answers 400 when the model's JSON is not clean, and small servers may not know this option. Then we ask again without it and read the JSON ourselves.
            ...(plain ? {} : { response_format: { type: 'json_object' } }),
            // Only providers that do not keep the text and do not train on it. No app name is sent.
            ...(router ? { reasoning: { effort: 'low' }, provider: { data_collection: 'deny' } } : /gpt-oss/.test(model) ? { reasoning_effort: 'low' } : {}) }),
        });
        body = ((await res.json().catch(() => null)) ?? {}) as Reply;
      } catch (e) {
        const slow = (e as Error).name === 'TimeoutError';
        if (!slow && attempt < 1 && this.timeLeft() > 5000) { await new Promise(r => setTimeout(r, 1000)); continue; } // a short network problem
        throw new NextModel(slow ? 'The AI did not answer in time.' : 'The AI server cannot be reached.', true);
      }
      this.last.tokensIn += Number(body.usage?.prompt_tokens) || 0; this.last.tokensOut += Number(body.usage?.completion_tokens) || 0;
      // OpenRouter also reports errors inside of an answer with status 200.
      const error = body.error ?? body.choices?.[0]?.error, code = Number(error?.code), status = !res.ok ? res.status : error ? (code >= 400 && code < 600 ? code : 502) : 200;

      if (status === 429 && waits < 4) {
        const reset = Number(res.headers.get('x-ratelimit-reset')), wait = Math.max((Number(res.headers.get('retry-after')) || (reset > 1e12 ? (reset - Date.now()) / 1000 : 5)), 1) * 1000;
        if (wait <= 35_000 && wait + 2000 < this.timeLeft()) { waits++; attempt--; await new Promise(r => setTimeout(r, wait)); continue; }
      }
      if (status === 429) throw new NextModel('The limit of the AI is used up for now.', true);
      if (status === 402) throw new NextModel(`${hostOf(cfg)}: no credits for this model.`, true);
      if (status === 401) throw new NextModel(`The AI key was not accepted by ${hostOf(cfg)}.`, true);
      if (status === 403) throw new NextModel(`The AI key was not accepted for this by ${hostOf(cfg)}.`, true);
      if (status === 404) throw new NextModel(router ? `${hostOf(cfg)}: no provider for ${model} that promises not to keep your code.` : `The AI server does not know the model ${model}.`, true);
      if (status === 400) {
        // Some models call a tool in their own way instead of writing JSON. Groq refuses that, but tells what was wanted.
        const call = error?.code === 'tool_use_failed' ? firstObject(String(body.error?.failed_generation ?? '')) : null;
        if (call && typeof call.name === 'string') return { tools: [{ ...(call.arguments && typeof call.arguments === 'object' ? call.arguments : {}), tool: call.name.replace(/^.*[.:]/, '') }] };
        if (!plain) { plain = true; continue; }
      }
      if (status !== 200) throw new NextModel(`The AI server answered with error ${status}.`, true);
      const o = firstObject(String(body.choices?.[0]?.message?.content ?? ''));
      if (o) return o;
      if (attempt >= 2 || plain) throw new NextModel('The AI gave no usable answer.', false);
      plain = true;
    }
  }
}

/** The first complete JSON object in a reply (models add thoughts, fences and extra text). */
export function firstObject(text: string): Record<string, unknown> | null {
  const s = text.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '');
  for (let i = s.indexOf('{'), tries = 0; i >= 0 && tries < 20; i = s.indexOf('{', i + 1), tries++) {
    let depth = 0, str = false;
    for (let k = i; k < s.length; k++) {
      const c = s[k];
      if (str) { if (c === '\\') k++; else if (c === '"') str = false; continue; }
      if (c === '"') str = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        try { const o = JSON.parse(s.slice(i, k + 1)); if (o && typeof o === 'object' && !Array.isArray(o)) return o; } catch { /* try the next one */ }
        break;
      }
    }
  }
  return null;
}
