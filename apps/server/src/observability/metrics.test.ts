import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MetricsRegistry } from './metrics.js';

describe('dependency-free metrics', () => {
  test('exports counters and durations with bounded, escaped labels', () => {
    const registry = new MetricsRegistry();
    registry.increment('http_requests_total', { method: 'GET', route: '/v1/me', status: 200 });
    registry.observe('http_request_duration_ms', 12.5, { route: '/v1/me' });
    const output = registry.prometheus();
    assert.match(output, /http_requests_total\{method="GET",route="\/v1\/me",status="200"\} 1/);
    assert.match(output, /http_request_duration_ms_count\{route="\/v1\/me"\} 1/);
    assert.match(output, /http_request_duration_ms_sum\{route="\/v1\/me"\} 12\.5/);
    assert.doesNotMatch(output, /authorization|password|token|body/i);
  });
});
