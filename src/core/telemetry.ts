// Tracing for the Verifier. Opt-in: does nothing unless FI_API_KEY and FI_SECRET_KEY are both set.
//
// Data rule (docs/PLAN.md): a trace holds step names, times, counts and verdicts — never chat text, code or file contents.
// The only exception is our own sample project, where everything is invented: CODEROOF_TRACE_CONTENT=demo.
//
// The Future AGI library lives in its own bundle (dist/trace.js) and is loaded only when it is needed,
// so the hook, the extension and the normal CLI stay small and fast. Tracing can never break a run.

import * as fs from 'fs';
import { createRequire } from 'module';
import * as path from 'path';
import { redactSecrets } from './sanitizer';

export type SpanKind = 'AGENT' | 'CHAIN' | 'TOOL' | 'LLM' | 'GUARDRAIL';
export type Attrs = Record<string, string | number | boolean>;

export interface Span {
  child(name: string, kind: SpanKind): Span;
  set(attrs: Attrs): void;
  /** Real text. Only leaves the computer for the sample project. */
  content(input?: string, output?: string): void;
  end(): void;
}

/** What dist/trace.js offers. */
export interface Backend {
  start(name: string, kind: SpanKind, parent?: unknown): { raw: unknown; set(attrs: Attrs): void; end(): void };
  finish(): Promise<void>;
}

export interface Tracer {
  /** Is anything sent? */
  on: boolean;
  start(name: string, kind: SpanKind): Span;
  /** Sends what is left. Never throws, and waits at most 5 seconds. */
  finish(): Promise<void>;
}

/** Attribute values that may leave the computer: short, one line, no text of the user. Names are fixed by our code. */
const SAFE_VALUE = /^[\w .,:/@+-]{0,80}$/;
export function safeAttrs(attrs: Attrs): Attrs {
  const out: Attrs = {};
  for (const [k, v] of Object.entries(attrs)) out[k] = typeof v !== 'string' || (SAFE_VALUE.test(v) && redactSecrets(v) === v) ? v : '[hidden]';
  return out;
}

const nullSpan: Span = { child: () => nullSpan, set() {}, content() {}, end() {} };
export const nullTracer: Tracer = { on: false, start: () => nullSpan, finish: async () => {} };

/** True only for the sample project that ships with CodeRoof. */
export function isSampleProject(root: string): boolean {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    return p.name === 'todo-api' && /the CodeRoof demo project/.test(String(p.description));
  } catch { return false; }
}

export function tracerFrom(backend: Backend, withContent: boolean): Tracer {
  const quiet = <T>(fn: () => T): T | undefined => { try { return fn(); } catch { return undefined; } };
  const wrap = (name: string, kind: SpanKind, parent?: unknown): Span => {
    const s = quiet(() => backend.start(name, kind, parent));
    if (!s) return nullSpan;
    return {
      child: (n, k) => wrap(n, k, s.raw),
      set: attrs => { quiet(() => s.set(safeAttrs(attrs))); },
      content: (input, output) => {
        if (!withContent) return;
        quiet(() => s.set({ ...(input === undefined ? {} : { 'input.value': redactSecrets(input).slice(0, 4000) }), ...(output === undefined ? {} : { 'output.value': redactSecrets(output).slice(0, 4000) }) }));
      },
      end: () => { quiet(() => s.end()); },
    };
  };
  return {
    on: true,
    start: (n, k) => wrap(n, k),
    finish: async () => {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        Promise.resolve().then(() => backend.finish()).catch(() => {}),
        new Promise<void>(r => { timer = setTimeout(r, 5000); }),
      ]);
      clearTimeout(timer);
    },
  };
}

/** The tracer for this run. `dir` = folder of the running bundle (trace.js sits next to it). */
export function openTracer(root: string, dir: string, env: NodeJS.ProcessEnv = process.env): { tracer: Tracer; note: string | null } {
  if (!env.FI_API_KEY || !env.FI_SECRET_KEY) return { tracer: nullTracer, note: null };
  const wants = env.CODEROOF_TRACE_CONTENT === 'demo', sample = isSampleProject(root);
  const note = wants && !sample ? 'CODEROOF_TRACE_CONTENT=demo works only in the CodeRoof sample project. No text or code is sent.' : null;
  try {
    // Not a static import: esbuild must not pull the big library into this bundle.
    const file = path.join(dir, 'trace.js');
    const { open } = createRequire(file)(file) as { open(): Backend };
    return { tracer: tracerFrom(open(), wants && sample), note };
  } catch {
    return { tracer: nullTracer, note: note ?? 'Tracing could not start. The check itself is not affected.' };
  }
}
