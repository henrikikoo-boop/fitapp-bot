import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeInviteCode } from './invites.js';

describe('normalizeInviteCode', () => {
  test('aceita o código exatamente como gerado', () => {
    assert.equal(normalizeInviteCode('ABCD2345'), 'ABCD2345');
  });

  test('aceita minúsculas', () => {
    assert.equal(normalizeInviteCode('abcd2345'), 'ABCD2345');
  });

  test('ignora espaços e hífens de quem copiou de outro lugar', () => {
    assert.equal(normalizeInviteCode('  ABCD-2345 '), 'ABCD2345');
    assert.equal(normalizeInviteCode('ABCD 2345'), 'ABCD2345');
  });

  test('rejeita comprimento errado', () => {
    assert.equal(normalizeInviteCode('ABCD234'), null);
    assert.equal(normalizeInviteCode('ABCD23456'), null);
    assert.equal(normalizeInviteCode(''), null);
  });

  test('rejeita caracteres fora do alfabeto do código', () => {
    // O, I, L, 0 e 1 não são usados na geração justamente por ambiguidade —
    // se aparecerem, foi erro de digitação.
    assert.equal(normalizeInviteCode('ABCD2O45'), null);
    assert.equal(normalizeInviteCode('ABCD2I45'), null);
    assert.equal(normalizeInviteCode('ABCD2045'), null);
    assert.equal(normalizeInviteCode('ABCD2145'), null);
  });

  test('rejeita texto solto', () => {
    assert.equal(normalizeInviteCode('meu convite'), null);
    assert.equal(normalizeInviteCode('/convite'), null);
  });
});
