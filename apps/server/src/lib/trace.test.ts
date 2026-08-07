import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildTraceparent, getTraceContext, newSpanId, newTraceId, parseTraceparent, runWithTrace, startSpan,
} from './trace.js';

test('traceparent round-trips through build/parse', () => {
  const traceId = newTraceId();
  const spanId = newSpanId();
  assert.equal(traceId.length, 32);
  assert.equal(spanId.length, 16);
  const parsed = parseTraceparent(buildTraceparent(traceId, spanId));
  assert.deepEqual(parsed, { traceId, spanId });
});

test('parseTraceparent rejects malformed headers instead of throwing', () => {
  assert.equal(parseTraceparent(undefined), null);
  assert.equal(parseTraceparent(''), null);
  assert.equal(parseTraceparent('not-a-traceparent'), null);
  assert.equal(parseTraceparent('01-deadbeef-cafebabe-01'), null);
});

test('startSpan without an inbound traceparent starts a fresh trace', () => {
  const span = startSpan({ correlationId: 'corr-1' });
  assert.equal(span.correlationId, 'corr-1');
  assert.equal(span.causationId, null);
  assert.equal(span.traceId.length, 32);
  assert.equal(span.spanId.length, 16);
});

test('startSpan with a valid traceparent joins the same trace as a child span', () => {
  const parentTraceId = newTraceId();
  const parentSpanId = newSpanId();
  const child = startSpan({
    traceparent: buildTraceparent(parentTraceId, parentSpanId),
    correlationId: 'corr-2',
  });
  assert.equal(child.traceId, parentTraceId, 'child stays on the parent trace');
  assert.equal(child.causationId, parentSpanId, 'child is caused by the parent span');
  assert.notEqual(child.spanId, parentSpanId, 'child gets its own span id');
});

test('getTraceContext is undefined outside any tracked context', () => {
  assert.equal(getTraceContext(), undefined);
});

test('runWithTrace scopes the context to the callback and restores after', async () => {
  const ctx = startSpan({ correlationId: 'corr-3' });
  const seenInside = await runWithTrace(ctx, async () => getTraceContext());
  assert.deepEqual(seenInside, ctx);
  assert.equal(getTraceContext(), undefined, 'context does not leak after runWithTrace returns');
});

test('nested runWithTrace calls do not leak into unrelated concurrent contexts', async () => {
  const ctxA = startSpan({ correlationId: 'corr-a' });
  const ctxB = startSpan({ correlationId: 'corr-b' });
  const [seenA, seenB] = await Promise.all([
    runWithTrace(ctxA, async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return getTraceContext();
    }),
    runWithTrace(ctxB, async () => {
      return getTraceContext();
    }),
  ]);
  assert.deepEqual(seenA, ctxA);
  assert.deepEqual(seenB, ctxB);
});
