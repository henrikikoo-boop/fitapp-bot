import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { getModelConfig, selectModel, shouldFallback } from './openrouter-config.js';

describe('OpenRouter model policy', () => {
  test('uses DeepSeek V4 Flash for every request profile', () => {
    const modelConfig = getModelConfig();
    for (const type of ['simple_query', 'complex_analysis', 'code_generation', 'data_extraction'] as const) {
      assert.equal(selectModel({ type, priority: 'high', isUrgent: false }, modelConfig), 'deepseek/deepseek-v4-flash');
    }
    assert.equal(modelConfig.fallbackModel, 'tencent/hy3-preview');
  });

  test('only falls back for provider availability failures', () => {
    const config = getModelConfig();
    assert.equal(shouldFallback(new Error('model overloaded'), config.defaultModel, config), true);
    assert.equal(shouldFallback(new Error('invalid prompt'), config.defaultModel, config), false);
    assert.equal(shouldFallback(new Error('model overloaded'), config.fallbackModel, config), false);
  });
});
