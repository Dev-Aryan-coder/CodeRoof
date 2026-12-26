// Talks to one AI model through the "chat completions" API (Groq, Ollama, LM Studio …). No other place sends anything.

import { redactSecrets } from '../sanitizer';

export interface AiConfig {
  baseUrl: string;
  /** Empty = first model that a local server lists. */
  model: string;
  /** Second reader. Also takes over when the first model is used up, and the other way round. */
  second?: string;
  apiKey?: string;
}

export const GROQ: Omit<AiConfig, 'apiKey'> = { baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', second: 'openai/gpt-oss-20b' };

export function hostOf(cfg: Pick<AiConfig, 'baseUrl'>): string {
  try { return new URL(cfg.baseUrl).hostname; } catch { return ''; }
}
/** Does the text stay on this computer? */
export const isLocalHost = (host: string) => /^(localhost|127(?:\.\d+){3}|\[?::1\]?)$/i.test(host);
export const isLocal = (cfg: Pick<AiConfig, 'baseUrl'>) => isLocalHost(hostOf(cfg));

/** From the environment: CODEROOF_AI_URL + CODEROOF_AI_MODEL, or GROQ_API_KEY. null = no AI. */
export function aiFromEnv(env: NodeJS.ProcessEnv = process.env): AiConfig | null {
  if (env.CODEROOF_AI_URL) {
    const cfg = { baseUrl: env.CODEROOF_AI_URL, model: env.CODEROOF_AI_MODEL ?? '', second: env.CODEROOF_AI_SECOND || undefined, apiKey: env.CODEROOF_AI_KEY };
    // A key never travels unencrypted, except to this computer.
    return /^https:\/\//i.test(cfg.baseUrl) || isLocal(cfg) ? cfg : null;
  }
  if (env.GROQ_API_KEY) return { ...GROQ, model: env.CODEROOF_AI_MODEL || GROQ.model, second: env.CODEROOF_AI_SECOND || GROQ.second, apiKey: env.GROQ_API_KEY };
  return null;
}

export class AiError extends Error {}

export interface AiSent { model: string; host: string; /** Exactly what is sent. */ text: string; what: string }

export class AiClient {
  requests = 0;
  /** Models that really answered in this run. */
  readonly used = new Set<string>();
  private readonly empty = new Set<string>();
  model: string;
  constructor(private readonly cfg: AiConfig, private readonly deadline: number, private readonly onSend: (s: AiSent) => void = () => {}, private readonly fetchFn: typeof fetch = fetch) { this.model = cfg.model; }

  private headers() { return { 'Content-Type': 'application/json', ...(this.cfg.apiKey ? { Authorization: `Bearer ${this.cfg.apiKey}` } : {}) }; }
  timeLeft() { return this.deadline - Date.now(); }

  private async pickModel(): Promise<void> {
    if (this.model) return;
    try {
      const r = await this.fetchFn(`${this.cfg.baseUrl.replace(/\/$/, '')}/models`, { headers: this.headers(), signal: AbortSignal.timeout(4000) });
      const list = ((await r.json()) as { data?: { id?: string }[] }).data ?? [];
      this.model = list.map(m => m.id ?? '').find(m => m && !/embed/i.test(m)) ?? '';
    } catch { /* handled below */ }
    if (!this.model) throw new AiError('The AI server does not answer.');
  }

  /** One question, one JSON object. Throws AiError with a reason that people understand. */
  async ask(what: string, system: string, user: string, opts: { maxTokens?: number; second?: boolean } = {}): Promise<Record<string, unknown>> {
    await this.pickModel();
    const order = [...new Set(opts.second ? [this.cfg.second ?? this.model, this.model] : [this.model, this.cfg.second ?? this.model])];
    for (const model of order) {
      if (this.empty.has(model)) continue;
      const o = await this.askOne(model, what, system, user, opts.maxTokens ?? 2000);
      if (o) { this.used.add(model); return o; }
      this.empty.add(model);
    }
    throw new AiError('The limit of the AI is used up for now.');
  }

  /** null = this model is used up. */
  private async askOne(model: string, what: string, system: string, user: string, maxTokens: number): Promise<Record<string, unknown> | null> {
    // Last line of defence: whatever the caller did, secrets are masked here again.
    const messages = [{ role: 'system', content: system }, { role: 'user', content: redactSecrets(user) }];
    let plain = false;
    for (let attempt = 0; ; attempt++) {
      const left = this.timeLeft();
      if (left < 2000) throw new AiError('The time was over.');
      this.requests++;
      this.onSend({ model, host: hostOf(this.cfg), text: messages[1].content, what });
      let res: Response;
      try {
        res = await this.fetchFn(`${this.cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST', headers: this.headers(), signal: AbortSignal.timeout(Math.min(left, 120_000)),
          body: JSON.stringify({ model, temperature: 0, max_tokens: maxTokens, messages,
            // Groq answers 400 when the model's JSON is not clean, and small servers may not know this option. Then we ask again without it and read the JSON ourselves.
            ...(plain ? {} : { response_format: { type: 'json_object' } }), ...(/gpt-oss/.test(model) ? { reasoning_effort: 'low' } : {}) }),
        });
      } catch (e) {
        if ((e as Error).name !== 'TimeoutError' && attempt < 1 && this.timeLeft() > 5000) { await new Promise(r => setTimeout(r, 1000)); continue; } // a short network problem
        throw new AiError((e as Error).name === 'TimeoutError' ? 'The AI did not answer in time.' : 'The AI server cannot be reached.');
      }
      if (res.status === 429 && attempt < 2) {
        const wait = Math.max(Number(res.headers.get('retry-after')) || 5, 1) * 1000;
        if (wait <= 30_000 && wait + 2000 < this.timeLeft()) { await new Promise(r => setTimeout(r, wait)); continue; }
      }
      if (res.status === 401 || res.status === 403) throw new AiError('The AI key was not accepted.');
      if (res.status === 429) return null;
      if (res.status === 400 && !plain) { plain = true; continue; }
      if (!res.ok) throw new AiError(`The AI server answered with error ${res.status}.`);
      const text = String(((await res.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? '');
      const o = firstObject(text);
      if (o) return o;
      if (attempt >= 2 || plain) throw new AiError('The AI gave no usable answer.');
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
