import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInviteDeepLink, parseInviteDeepLink } from './deep-links.js';

test('deep links accept only the controlled app scheme or configured HTTPS host', () => {
  assert.deepEqual(parseInviteDeepLink('ascenda://invite/ABCD2345'), { code: 'ABCD2345' });
  assert.deepEqual(parseInviteDeepLink('https://app.example.test/invite/ABCD2345', ['app.example.test']), { code: 'ABCD2345' });
  assert.equal(parseInviteDeepLink('https://evil.example/invite/ABCD2345', ['app.example.test']), null);
  assert.equal(parseInviteDeepLink('ascenda://invite/ABCD1234'), null);
  assert.equal(createInviteDeepLink('abcd2345'), 'ascenda://invite/ABCD2345');
});
