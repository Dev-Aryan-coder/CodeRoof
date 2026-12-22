// Talks to the CodeRoof server (Spring Boot): IDE sign-in + "CodeRoof AI" auto-labelling.
// The Groq keys live on the server — the extension only holds the user's CodeRoof sign-in token.
// No vscode imports, so it is unit-testable with a fake fetch.

import { sanitize } from '../sanitizer';
import { Verdict } from '../classifier/types';

type FetchFn = typeof fetch;

export interface CloudUser { id: number; email: string; name: string; plan: string; planLabel: string }
export interface CloudUsage { plan: string; planLabel: string; used: number; limit: number; remaining: number; resetsAt: string }

export interface DeviceStart { deviceCode: string; userCode: string; verifyUrl: string; expiresAt: string; intervalSec: number }
export type PollResult =
  | { status: 'pending' | 'denied' | 'expired' }
  | { status: 'approved'; token: string; user: CloudUser; usage: CloudUsage };

/**
 * What one classify call produced.
 *  ok           → verdict (+ usage)
 *  limit        → free/paid daily limit used up (usage, upgradeUrl)
 *  unauthorized → token revoked / signed out on the website
 *  unavailable  → server down, AI busy, not configured — retry later, never counted
 */
export type ClassifyResult =
  | { kind: 'ok'; verdict: Verdict; usage: CloudUsage | null }
  | { kind: 'limit'; usage: CloudUsage | null; upgradeUrl: string | null; message: string }
  | { kind: 'unauthorized' }
  | { kind: 'unavailable'; message: string };

export interface CodebaseCredits { plan: string; planLabel: string; used: number; limit: number; remaining: number; resetsAt: string }

/** What one /api/codebase/summarize call produced. */
export type ExplainResult =
  | { kind: 'ok'; summaries: { path: string; text: string }[]; failed: string[]; credits: CodebaseCredits | null }
  | { kind: 'plan'; message: string; upgradeUrl: string | null }
  | { kind: 'credits'; message: string; credits: CodebaseCredits | null; upgradeUrl: string | null }
  | { kind: 'unauthorized' }
  | { kind: 'unavailable'; message: string };

/** Exactly what leaves the PC for one label (also written to .coderoof/sent-log.jsonl). */
export function cloudPayload(previousAnswer: string, nextMessage: string) {
  return { previousAnswer: sanitize(previousAnswer, 500), nextMessage: sanitize(nextMessage, 300) };
}

export class CloudClient {
  constructor(
    private readonly serverUrl: string,
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  private url(path: string) { return `${this.serverUrl.replace(/\/+$/, '')}${path}`; }

  private async post(path: string, body: unknown, token?: string, timeoutMs = 10000) {
    return this.fetchFn(this.url(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  async startDeviceLogin(clientName: string): Promise<DeviceStart> {
    const res = await this.post('/api/device/start', { clientName });
    if (!res.ok) throw new Error(`CodeRoof server answered HTTP ${res.status}`);
    return (await res.json()) as DeviceStart;
  }

  async pollDeviceLogin(deviceCode: string): Promise<PollResult> {
    const res = await this.post('/api/device/poll', { deviceCode });
    if (res.status === 429 || res.status >= 500) return { status: 'pending' }; // server busy or rate limit — keep waiting
    if (!res.ok) return { status: 'expired' };
    return (await res.json()) as PollResult;
  }

  /** null = token no longer valid; throws if the server can't be reached. */
  async me(token: string): Promise<{ user: CloudUser; usage: CloudUsage } | null> {
    const res = await this.fetchFn(this.url('/api/me'), {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000),
    });
    if (res.status === 401) return null;
    if (!res.ok) throw new Error(`CodeRoof server answered HTTP ${res.status}`);
    return (await res.json()) as { user: CloudUser; usage: CloudUsage };
  }

  async signOut(token: string): Promise<void> {
    try { await this.post('/api/auth/logout', {}, token, 5000); } catch { /* signing out locally is what matters */ }
  }

  /** Never throws. `payload` must come from cloudPayload(). */
  async classify(token: string, payload: { previousAnswer: string; nextMessage: string }): Promise<ClassifyResult> {
    let res: Response;
    try {
      res = await this.post('/api/classify', payload, token, 20000);
    } catch {
      return { kind: 'unavailable', message: 'CodeRoof server not reachable' };
    }
    let body: Record<string, unknown> = {};
    try { body = (await res.json()) as Record<string, unknown>; } catch { /* empty / not JSON */ }

    if (res.status === 401) return { kind: 'unauthorized' };
    if (res.status === 429) {
      return {
        kind: 'limit',
        usage: (body.usage as CloudUsage) ?? null,
        upgradeUrl: typeof body.upgradeUrl === 'string' ? body.upgradeUrl : null,
        message: typeof body.message === 'string' ? body.message : 'Daily CodeRoof AI limit reached.',
      };
    }
    if (!res.ok) {
      return { kind: 'unavailable', message: typeof body.message === 'string' ? body.message : `HTTP ${res.status}` };
    }
    const status = String(body.status ?? '').toUpperCase();
    if (status !== 'AGREED' && status !== 'DISAGREED' && status !== 'OPEN') {
      return { kind: 'unavailable', message: 'unexpected answer from server' };
    }
    const confidence = Number(body.confidence);
    return {
      kind: 'ok',
      verdict: {
        status,
        confidence: Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : 0.5,
        reason: typeof body.reason === 'string' ? body.reason : '',
        topic: typeof body.topic === 'string' && body.topic ? body.topic : null,
        source: 'cloud',
      },
      usage: (body.usage as CloudUsage) ?? null,
    };
  }

  /** This month's codebase credits; null = signed out. Throws if the server can't be reached. */
  async codebaseCredits(token: string): Promise<CodebaseCredits | null> {
    const res = await this.fetchFn(this.url('/api/codebase/credits'), {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000),
    });
    if (res.status === 401) return null;
    if (!res.ok) throw new Error(`CodeRoof server answered HTTP ${res.status}`);
    return (await res.json()) as CodebaseCredits;
  }

  /** Never throws. One call = up to 5 files, 1 credit each (failed files are not charged). */
  async explainFiles(token: string, project: string, files: readonly { path: string; language: string; context: string; content: string }[]): Promise<ExplainResult> {
    let res: Response;
    try {
      res = await this.post('/api/codebase/summarize', { project, files }, token, 180_000);
    } catch {
      return { kind: 'unavailable', message: 'CodeRoof server not reachable' };
    }
    let body: Record<string, unknown> = {};
    try { body = (await res.json()) as Record<string, unknown>; } catch { /* empty */ }
    const msg = (fallback: string) => (typeof body.message === 'string' ? body.message : fallback);
    const upgradeUrl = typeof body.upgradeUrl === 'string' ? body.upgradeUrl : null;
    if (res.status === 401) return { kind: 'unauthorized' };
    if (res.status === 403 && body.error === 'PLAN_REQUIRED') return { kind: 'plan', message: msg('This is a CodeRoof Pro feature.'), upgradeUrl };
    if (res.status === 429 && body.error === 'CREDITS_USED') {
      return { kind: 'credits', message: msg('No codebase credits left this month.'), credits: (body.credits as CodebaseCredits) ?? null, upgradeUrl };
    }
    if (!res.ok) return { kind: 'unavailable', message: msg(`HTTP ${res.status}`) };
    const summaries = Array.isArray(body.summaries)
      ? (body.summaries as { path?: unknown; text?: unknown }[])
        .filter(s => typeof s.path === 'string' && typeof s.text === 'string')
        .map(s => ({ path: s.path as string, text: s.text as string }))
      : [];
    const failed = Array.isArray(body.failed) ? (body.failed as unknown[]).filter((p): p is string => typeof p === 'string') : [];
    return { kind: 'ok', summaries, failed, credits: (body.credits as CodebaseCredits) ?? null };
  }
}
