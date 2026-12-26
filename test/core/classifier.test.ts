import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyVerdict, findCandidates, runChain } from '../../src/core/classifier/chain';
import { buildPrompt, classifyWithLlm, listModels, parseVerdict } from '../../src/core/classifier/llm';
import { classifyByRules } from '../../src/core/classifier/rules';
import { Verdict } from '../../src/core/classifier/types';
import { writeConfig } from '../../src/core/config';
import { ingest } from '../../src/core/ingest';
import { setManualStatus } from '../../src/core/ledgerOps';
import { coderoofPaths } from '../../src/core/paths';
import { redactSecrets, sanitize, stripCodeBlocks } from '../../src/core/sanitizer';
import { LedgerStore } from '../../src/core/store';
import { DEFAULT_CONFIG } from '../../src/core/types';

describe('rules (level 1, no AI)', () => {
  const cases: [string, 'AGREED' | 'DISAGREED' | null][] = [
    ['thanks!', 'AGREED'],
    ['perfect, that works', 'AGREED'],
    ['got it', 'AGREED'],
    ['ok now add input validation to it', 'AGREED'],
    ['now add unit tests', 'AGREED'],
    ['It works now, thank you so much', 'AGREED'],
    ["No, that's wrong — use StringBuilder instead.", 'DISAGREED'],
    ['use StringBuilder instead', 'DISAGREED'],
    ['explain it in the simple way', 'DISAGREED'],
    ['still getting the same error', 'DISAGREED'],
    ["it doesn't work", 'DISAGREED'],
    ['Exception in thread "main" java.lang.NullPointerException', 'DISAGREED'],
    ['Traceback (most recent call last):\n  File "a.py", line 3', 'DISAGREED'],
    ["thanks but it doesn't work", 'DISAGREED'], // disagreement wins
    ['what is mysql', null],                      // new unrelated question → unclear
    ['Give me an example.', null],
  ];
  it.each(cases)('%s → %s', (msg, expected) => {
    expect(classifyByRules(msg)?.status ?? null).toBe(expected);
  });

  it('a long message starting with "ok" is only weakly agreeing', () => {
    const v = classifyByRules('ok ' + 'so here is a lot of context about my project setup and stack '.repeat(3))!;
    expect(v.status).toBe('AGREED');
    expect(v.confidence).toBeLessThan(0.8);
  });
});

describe('sanitizer (what may leave the PC)', () => {
  it('replaces code blocks with a placeholder', () => {
    expect(stripCodeBlocks('Try:\n```java\nint a;\nint b;\n```\ndone')).toBe('Try:\n[code block: 2 lines, java]\ndone');
  });

  it('redacts common secrets', () => {
    const text = [
      'key sk-abcdefghijklmnopqrstuvwx',
      'GROQ_API_KEY=gsk_abcdefghijklmnopqrstuvwxyz123',
      'password: hunter22',
      'Authorization: Bearer abc.def.ghijklmnop',
      'mail me at someone@example.com',
      'postgres://admin:s3cret@db.host/app',
      'AKIAABCDEFGHIJKLMNOP',
    ].join('\n');
    const out = redactSecrets(text);
    for (const secret of ['sk-abcdef', 'gsk_abc', 'hunter22', 'ghijklmnop', 'someone@example.com', 's3cret', 'AKIAABCD']) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain('postgres://[REDACTED]@db.host');
  });

  it('truncates', () => {
    expect(sanitize('x'.repeat(1000), 500)).toHaveLength(500);
  });

  it('the prompt sent to a model contains no code and no secrets', () => {
    const p = buildPrompt('Here:\n```js\nconst key = "sk-abcdefghijklmnopqrstuvwx";\n```', 'thanks, my token=abcd1234efgh');
    expect(p).not.toContain('sk-abcdef');
    expect(p).not.toContain('abcd1234efgh');
    expect(p).toContain('[code block: 1 line, js]');
  });
});

describe('parseVerdict (model replies)', () => {
  it('reads plain JSON', () => {
    expect(parseVerdict('{"status":"agreed","confidence":0.92,"reason":"thanks","topic":"String Reverse"}', 'local'))
      .toEqual({ status: 'AGREED', confidence: 0.92, reason: 'thanks', topic: 'string-reverse', source: 'local' });
  });
  it('handles code fences, <think> blocks and percent confidence', () => {
    const v = parseVerdict('<think>hmm {"x":1}</think>\n```json\n{"status":"DISAGREED","confidence":85}\n```', 'local')!;
    expect(v.status).toBe('DISAGREED');
    expect(v.confidence).toBe(0.85);
  });
  it('rejects garbage', () => {
    expect(parseVerdict('I think they agreed', 'local')).toBeNull();
    expect(parseVerdict('{"status":"MAYBE"}', 'local')).toBeNull();
  });
});

describe('LLM client (fake server)', () => {
  const okFetch = vi.fn(async (url: string) => {
    if (String(url).endsWith('/models')) return new Response(JSON.stringify({ data: [{ id: 'text-embedding-nomic' }, { id: 'qwen2.5-1.5b' }] }));
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"status":"OPEN","confidence":0.6,"reason":"new topic","topic":"emoji"}' } }] }));
  }) as unknown as typeof fetch;

  it('lists models and skips embedding models when no model is configured', async () => {
    const cfg = { baseUrl: 'http://x/v1', model: '', source: 'local' as const };
    expect(await listModels(cfg, okFetch)).toEqual(['text-embedding-nomic', 'qwen2.5-1.5b']);
    const v = await classifyWithLlm(cfg, 'answer', 'question', okFetch);
    expect(v?.status).toBe('OPEN');
    const body = JSON.parse((okFetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls.at(-1)![1].body as string);
    expect(body.model).toBe('qwen2.5-1.5b');
  });

  it('returns null (never throws) when the server is down', async () => {
    const down = (async () => { throw new Error('ECONNREFUSED'); }) as unknown as typeof fetch;
    expect(await listModels({ baseUrl: 'http://x', model: '', source: 'local' }, down)).toBeNull();
    expect(await classifyWithLlm({ baseUrl: 'http://x', model: 'm', source: 'local' }, 'a', 'b', down)).toBeNull();
  });
});

describe('chain', () => {
  const model = (v: Partial<Verdict> | null) => vi.fn(async () => (v ? { status: 'OPEN', confidence: 0.5, reason: '', topic: null, source: 'local', ...v } as Verdict : null));

  it('clear rules never call a model', async () => {
    const local = model({ status: 'DISAGREED', confidence: 1 });
    const v = await runChain('a', 'thanks!', { mode: 'auto', threshold: 0.8, local });
    expect(v?.status).toBe('AGREED');
    expect(local).not.toHaveBeenCalled();
  });

  it('unclear → local model; local down → CodeRoof AI; nothing → null', async () => {
    const localDown = model(null);
    const cloud = model({ status: 'AGREED', confidence: 0.9, source: 'cloud' });
    expect((await runChain('a', 'what is mysql', { mode: 'auto', threshold: 0.8, local: localDown, cloud }))?.source).toBe('cloud');
    expect(await runChain('a', 'what is mysql', { mode: 'auto', threshold: 0.8 })).toBeNull();
  });

  it('rules mode never calls models; off mode does nothing', async () => {
    const local = model({ status: 'AGREED', confidence: 1 });
    expect(await runChain('a', 'what is mysql', { mode: 'rules', threshold: 0.8, local })).toBeNull();
    expect(await runChain('a', 'thanks', { mode: 'off', threshold: 0.8, local })).toBeNull();
    expect(local).not.toHaveBeenCalled();
  });
});

describe('candidates + apply (with the real fixture)', () => {
  const FIXTURE = path.join(__dirname, '../fixtures/antigravity/transcript_full.jsonl');
  const CONV = '6b2925ec-b836-490d-90e8-ce6df0fa1a3b';
  let root: string;
  let store: LedgerStore;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-cls-'));
    writeConfig(root, DEFAULT_CONFIG);
    const t = path.join(root, 'b', 'transcript_full.jsonl');
    fs.mkdirSync(path.dirname(t), { recursive: true });
    fs.copyFileSync(FIXTURE, t);
    fs.appendFileSync(coderoofPaths(root).inbox, JSON.stringify({ v: 1, event: 'Stop', conversationId: CONV, transcriptPath: t, fullyIdle: true, ts: '' }) + '\n');
    store = new LedgerStore(root).load();
    ingest(root, store);
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('every turn except the last one has a follow-up message', () => {
    const c = findCandidates(store.all());
    expect(c.map(x => x.turn.stepIndex)).toEqual([0, 2, 4, 6, 8]);
    expect(c[1].nextMessage).toBe("No, that's wrong — use StringBuilder instead.");
  });

  it('rules-only run on the real Phase 0 chat', async () => {
    for (const c of findCandidates(store.all())) {
      applyVerdict(store, c.turn.id, await runChain(c.turn.answer, c.nextMessage, { mode: 'rules', threshold: 0.8 }), 0.8);
    }
    expect(store.get(`${CONV}:2`)!.status).toBe('DISAGREED'); // "No, that's wrong" → the reverse() answer
    expect(store.get(`${CONV}:4`)!.status).toBe('DISAGREED'); // next message pasted a NullPointerException
    expect(store.get(`${CONV}:0`)!.status).toBe('OPEN');      // next was a new question
    expect(store.get(`${CONV}:0`)!.source).toBe('rules');     // …and it won't be retried
    expect(findCandidates(store.all())).toHaveLength(0);
  });

  it('an unsure AI model sends the answer to Needs Review', () => {
    applyVerdict(store, `${CONV}:0`, { status: 'AGREED', confidence: 0.6, reason: 'maybe', topic: 'rest-api', source: 'local' }, 0.8);
    const t = store.get(`${CONV}:0`)!;
    expect(t.status).toBe('NEEDS_REVIEW');
    expect(t.topic).toBe('api-design'); // AI labels map onto shared subjects so they match guessed topics
  });

  it('NEVER overwrites a decision the user made', () => {
    setManualStatus(store, `${CONV}:2`, 'AGREED');
    expect(applyVerdict(store, `${CONV}:2`, { status: 'DISAGREED', confidence: 1, reason: '', topic: null, source: 'cloud' }, 0.8)).toBeNull();
    expect(store.get(`${CONV}:2`)!.status).toBe('AGREED');
    expect(findCandidates(store.all()).map(c => c.turn.stepIndex)).not.toContain(2);
  });
});

describe('safety net: an AI "AGREED" to a plain question goes to review', () => {
  const agreed = { status: 'AGREED' as const, confidence: 0.95, reason: 'x', topic: null, source: 'local' as const };
  it('caps AGREED for questions (seen live with qwen2.5:1.5b)', async () => {
    for (const q of ['how do I connect to mysql from spring boot?', 'hmm, what about strings with emojis?', 'what about unicode']) {
      const v = await runChain('a', q, { mode: 'local', threshold: 0.8, local: async () => agreed });
      expect(v?.confidence).toBeLessThan(0.8);
    }
  });
  it('keeps real agreement and other labels', async () => {
    expect(await runChain('a', 'nice, can it also sort?', { mode: 'local', threshold: 0.8, local: async () => agreed })).toMatchObject({ status: 'AGREED', source: 'rules' });
    expect((await runChain('a', 'use it in the login page', { mode: 'local', threshold: 0.8, local: async () => agreed }))?.confidence).toBe(0.95);
    const dis = { ...agreed, status: 'DISAGREED' as const };
    expect((await runChain('a', 'what? that is broken?', { mode: 'local', threshold: 0.8, local: async () => dis }))?.confidence).toBe(0.95);
  });
});

describe('a friendly word before a question is not agreement', () => {
  it.each([
    'Okay, what about switching from MySQL to Postgres?', 'Sure, why did it return 500?', 'Nice, but is this safe against SQL injection?',
    'Right, so where do I put the key?', 'ok but how do I run it', 'Great, does it handle empty input?', 'Thanks, why is it so slow?', 'So it works?',
  ])('unsure: %s', msg => {
    const v = classifyByRules(msg);
    expect(v === null || v.status !== 'AGREED' || v.confidence < 0.8).toBe(true);
  });
  it.each([
    'Thanks, works great!', 'ok now add input validation to it', 'Thanks! What should we do next?', 'Perfect. How do I deploy it?', 'Thanks, can you also add tests?',
    'It works now! Why was it broken?', 'yes', 'ok, understood what you mean', 'ok do it', 'ok will do',
  ])('still agreed: %s', msg => { expect(classifyByRules(msg)).toMatchObject({ status: 'AGREED' }); expect(classifyByRules(msg)!.confidence).toBeGreaterThanOrEqual(0.8); });
  it('an AI that says AGREED to such a question does not get through either', async () => {
    const out = await runChain('Use MySQL.', 'Okay, what about switching to Postgres?', { mode: 'local', threshold: 0.8, local: async () => ({ status: 'AGREED', confidence: 0.95, reason: 'accepts', topic: null, source: 'local' }) });
    expect(out!.confidence).toBeLessThan(0.8);
  });
});
