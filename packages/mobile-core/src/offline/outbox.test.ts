import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MobileOutbox, type OutboxStorage } from './outbox.js';

function memoryStorage(): OutboxStorage {
  let value: string | null = null;
  return {
    async getItem() { return value; },
    async setItem(_key, next) { value = next; },
  };
}

test('outbox persists before sending and removes only accepted operations', async () => {
  const outbox = new MobileOutbox(memoryStorage(), 'test');
  await outbox.enqueue('workout', { action: 'set' }, 'operation-123');
  await outbox.enqueue('workout', { action: 'set' }, 'operation-123');
  assert.equal((await outbox.list()).length, 1);

  const result = await outbox.drain(async () => { throw new Error('offline'); });
  assert.deepEqual(result, { sent: 0, pending: 1 });
  assert.equal((await outbox.list())[0]?.attempts, 1);
  const sent = await outbox.drain(async () => undefined);
  assert.deepEqual(sent, { sent: 1, pending: 0 });
  assert.deepEqual(await outbox.list(), []);
});
