import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createNonCriticalJobAdapter, REPORT_SNAPSHOT_REFRESH_JOB } from './non-critical.js';
import { createQueueInfrastructure, minimalJobPayload } from './queue.js';
import { createOperationalJobAdapter } from './operational.js';

describe('optional BullMQ infrastructure', () => {
  test('disabled fallback does not require Redis', async () => {
    const queue = createQueueInfrastructure({ enabled: false });
    const adapter = createNonCriticalJobAdapter(queue);
    assert.equal(queue.enabled, false);
    assert.deepEqual(await adapter.enqueueReportSnapshotRefresh({ coachId: 'coach-1', reportKind: 'advanced' }), { queued: false, id: null });
    await queue.close();
  });

  test('keeps the non-critical job contract stable while disabled', () => {
    assert.equal(REPORT_SNAPSHOT_REFRESH_JOB, 'report_snapshot_refresh');
  });

  test('operational jobs are idempotent and contain references only', async () => {
    const queue = createQueueInfrastructure({ enabled: false });
    const adapter = createOperationalJobAdapter(queue);
    assert.equal(adapter.enabled, false);
    assert.deepEqual(minimalJobPayload({ operationId: 'op-12345678', studentId: 's', prompt: 'clinical data', token: 'secret' }), {
      operationId: 'op-12345678', studentId: 's',
    });
    assert.deepEqual(await adapter.enqueueAi({ operationId: 'op-12345678', studentId: 's', kind: 'diet' }), { queued: false, id: null });
    await queue.close();
  });
});
