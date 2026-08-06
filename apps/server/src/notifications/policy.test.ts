import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { features } from '../config.js';
import { decidePush, DEFAULT_STUDENT_PUSH_POLICY, safePushContent } from './policy.js';

describe('safe push policy', () => {
  test('never uses caller content and keeps a closed notification vocabulary', () => {
    const content = safePushContent('publication');
    assert.equal(content.body.includes('plano'), false);
    assert.deepEqual(content.data, { kind: 'publication' });
  });

  test('kill switch/provider opt-in is fail closed', () => {
    const decision = decidePush(DEFAULT_STUDENT_PUSH_POLICY, 'message', new Date('2026-08-04T15:00:00Z'));
    assert.equal(features.push, false);
    assert.deepEqual(decision, { allowed: false, reason: 'kill_switch' });
  });

  test('class mode and frequency limit suppress delivery', () => {
    const original = features.push;
    features.push = true;
    try {
      const classMode = decidePush({ ...DEFAULT_STUDENT_PUSH_POLICY, classModeUntil: '2026-08-04T16:00:00Z' }, 'message', new Date('2026-08-04T15:00:00Z'));
      assert.deepEqual(classMode, { allowed: false, reason: 'class_mode' });
      const limited = decidePush(DEFAULT_STUDENT_PUSH_POLICY, 'message', new Date('2026-08-04T15:00:00Z'), 3);
      assert.deepEqual(limited, { allowed: false, reason: 'frequency_limit' });
    } finally {
      features.push = original;
    }
  });
});
