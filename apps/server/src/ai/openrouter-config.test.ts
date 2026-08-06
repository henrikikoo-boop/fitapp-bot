import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { getModelConfig, selectModel, shouldFallback } from './openrouter-config.js';

describe('OpenRouter model policy', () => {
  test('uses Hy3 for every request profile', () => {
    const modelConfig = getModelConfig();
    for (const type of ['simple_query', 'complex_analysis', 'code_generation', 'data_extraction'] as const) {
      assert.equal(selectModel({ type, priority: 'high', isUrgent: false }, modelConfig), 'tencent/hy3-preview');
    }
    assert.equal(modelConfig.fallbackModel, 'deepseek/deepseek-v4-pro');
  });

  test('only falls back for provider availability failures', () => {
    const config = getModelConfig();
    assert.equal(shouldFallback(new Error('model overloaded'), config.defaultModel, config), true);
    assert.equal(shouldFallback(new Error('invalid prompt'), config.defaultModel, config), false);
    assert.equal(shouldFallback(new Error('model overloaded'), config.fallbackModel, config), false);
  });
});
