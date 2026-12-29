// The Future AGI side of tracing (bundled alone as dist/trace.js, loaded only when both keys are set).

import { ProjectType, register } from '@traceai/fi-core';
import { DiagLogLevel, ROOT_CONTEXT, Span, SpanStatusCode, context, diag, trace } from '@opentelemetry/api';
import type { Attrs, Backend, SpanKind } from '../core/telemetry';

export function open(): Backend {
  diag.setLogger({ error() {}, warn() {}, info() {}, debug() {}, verbose() {} }, DiagLogLevel.NONE);
  const provider = register({ projectName: process.env.FI_PROJECT_NAME || 'coderoof-verifier', projectType: ProjectType.OBSERVE, batch: true, setGlobalTracerProvider: false });
  const tracer = provider.getTracer('coderoof-verifier');
  return {
    start(name: string, kind: SpanKind, parent?: unknown) {
      const ctx = parent ? trace.setSpan(context.active(), parent as Span) : ROOT_CONTEXT;
      const span = tracer.startSpan(name, { attributes: { 'fi.span.kind': kind } }, ctx);
      let failed = false;
      return {
        raw: span,
        set: (a: Attrs) => { if (a.failed === true) failed = true; span.setAttributes(a); },
        end: () => { span.setStatus({ code: failed ? SpanStatusCode.ERROR : SpanStatusCode.OK }); span.end(); },
      };
    },
    async finish() { await provider.forceFlush(); await provider.shutdown(); },
  };
}
