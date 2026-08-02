import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveOperationId } from './operation-id.js';

test('each request without an operation id receives a distinct id for the same student', () => {
  const first = resolveOperationId();
  const second = resolveOperationId();
  assert.notEqual(first, second);
  assert.equal(resolveOperationId(first), first);
});
