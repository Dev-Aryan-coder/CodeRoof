import { describe, expect, it, vi } from 'vitest';
import { normalizeMode } from '../../src/core/classifier/types';
import { CloudClient, cloudPayload } from '../../src/core/cloud/client';

function reply(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}
const usage = { plan: 'FREE', planLabel: 'Free', used: 3, limit: 50, remaining: 47, resetsAt: '2026-12-22T00:00:00Z' };

describe('what leaves the PC', () => {
  it('removes code and secrets and cuts the length', () => {
    const p = cloudPayload(
      'Set it like this:\n```js\nconst SECRET_CODE = 1;\n```\napi_key=sk-abcdefghijklmnopqrstuvwxyz and ' + 'x'.repeat(2000),
      'thanks! my email is me@example.com',
    );
    expect(p.previousAnswer).not.toContain('SECRET_CODE');
    expect(p.previousAnswer).not.toContain('sk-abcdefghijklmnopqrstuvwxyz');
    expect(p.previousAnswer.length).toBeLessThanOrEqual(510);
    expect(p.nextMessage).not.toContain('me@example.com');
  });
});

describe('CloudClient.classify', () => {
  const payload = { previousAnswer: 'a', nextMessage: 'b' };

  it('ok → verdict with source cloud + usage, sends the bearer token', async () => {
    const f = reply(200, { status: 'AGREED', confidence: 0.92, reason: 'works', topic: 'java-strings', usage });
    const r = await new CloudClient('http://srv/', f as unknown as typeof fetch).classify('cr_tok', payload);
    expect(r).toEqual({ kind: 'ok', verdict: { status: 'AGREED', confidence: 0.92, reason: 'works', topic: 'java-strings', source: 'cloud' }, usage });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://srv/api/classify');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer cr_tok');
  });

  it('429 → limit with upgrade link', async () => {
    const f = reply(429, { error: 'LIMIT_REACHED', message: 'You used all 50.', usage, upgradeUrl: 'http://site/#/plans' });
    const r = await new CloudClient('http://srv', f as unknown as typeof fetch).classify('t', payload);
    expect(r).toEqual({ kind: 'limit', usage, upgradeUrl: 'http://site/#/plans', message: 'You used all 50.' });
  });

  it('401 → unauthorized; 503 / network / junk → unavailable (never throws)', async () => {
    expect((await new CloudClient('http://srv', reply(401, {}) as unknown as typeof fetch).classify('t', payload)).kind).toBe('unauthorized');
    expect(await new CloudClient('http://srv', reply(503, { message: 'busy' }) as unknown as typeof fetch).classify('t', payload))
      .toEqual({ kind: 'unavailable', message: 'busy' });
    const down = vi.fn(async () => { throw new TypeError('fetch failed'); });
    expect((await new CloudClient('http://srv', down as unknown as typeof fetch).classify('t', payload)).kind).toBe('unavailable');
    expect((await new CloudClient('http://srv', reply(200, { status: 'MAYBE' }) as unknown as typeof fetch).classify('t', payload)).kind).toBe('unavailable');
  });
});

describe('sign-in + settings', () => {
  it('device poll: server error counts as expired', async () => {
    expect(await new CloudClient('http://srv', reply(400, {}) as unknown as typeof fetch).pollDeviceLogin('dc')).toEqual({ status: 'expired' });
    expect(await new CloudClient('http://srv', reply(429, {}) as unknown as typeof fetch).pollDeviceLogin('dc')).toEqual({ status: 'pending' });
  });

  it('me(): 401 → null', async () => {
    expect(await new CloudClient('http://srv', reply(401, {}) as unknown as typeof fetch).me('t')).toBeNull();
  });

  it('old "groq" setting becomes CodeRoof AI', () => {
    expect(normalizeMode('groq')).toBe('cloud');
    expect(normalizeMode('local')).toBe('local');
    expect(normalizeMode('nonsense')).toBe('auto');
  });
});
