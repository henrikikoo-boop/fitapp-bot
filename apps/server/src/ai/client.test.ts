import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { contentWithImages, estimateCostUsdMicros, ChatMessage } from './client.js';

describe('multimodal content contract', () => {
  test('concatenates text and images as user message parts', () => {
    const parts = contentWithImages('Avalia o corpo abaixo', [{ url: 'https://cdn.local/frente.jpg', detail: 'low' }]);
    assert.deepEqual(parts, [
      { type: 'text', text: 'Avalia o corpo abaixo' },
      { type: 'image_url', image_url: { url: 'https://cdn.local/frente.jpg', detail: 'low' } },
    ]);
    const message: ChatMessage = { role: 'user', content: parts };
    assert.equal(message.role, 'user');
    assert.equal(message.content.length, 2);
  });
  test('defaults image detail to low (economia de tokens)', () => {
    const parts = contentWithImages('ok', [{ url: 'https://cdn.local/1.jpg' }]);
    assert.equal((parts[1] as { image_url: { detail: string } }).image_url.detail, 'low');
  });
});

describe('ai cost estimation', () => {
  test('prices a vision run in micros of a dollar', () => {
    const cost = estimateCostUsdMicros({ promptTokens: 5_800, completionTokens: 700 });
    assert.ok(cost > 0);
  });
  test('keeps mini-class rounds under a cent (sustainable per the annex)', () => {
    const costUsd = estimateCostUsdMicros({ promptTokens: 5_800, completionTokens: 700 }) / 1_000_000;
    assert.ok(costUsd < 0.01, `expected < $0.01, got $${costUsd}`);
  });
  test('quotes premium (Sonnet) higher but still per-round reasonable', () => {
    const sonnet = estimateCostUsdMicros({ model: 'anthropic/claude-sonnet-4.6', promptTokens: 5_800, completionTokens: 700 });
    const mini = estimateCostUsdMicros({ promptTokens: 5_800, completionTokens: 700 });
    assert.ok(sonnet > mini * 10);
  });
  test('rejects negative token counts', () => {
    assert.throws(() => estimateCostUsdMicros({ promptTokens: -1, completionTokens: 0 }), RangeError);
  });
});