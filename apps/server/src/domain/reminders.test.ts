import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { BACKOFF_THRESHOLD, buildReminderMessage, shouldRemindToday } from './reminders.js';

// Datas "locais" na convenção de nextLocalOccurrence: campos UTC representam
// o horário local. 2026-08-03 é uma segunda-feira; 2026-08-08 é um sábado.
const MONDAY = new Date('2026-08-03T19:00:00Z');
const WEDNESDAY = new Date('2026-08-05T19:00:00Z');
const SATURDAY = new Date('2026-08-08T19:00:00Z');
const SUNDAY = new Date('2026-08-09T19:00:00Z');

describe('shouldRemindToday', () => {
  test('daily lembra todo dia, incluindo fim de semana', () => {
    assert.equal(shouldRemindToday('daily', MONDAY, 0), true);
    assert.equal(shouldRemindToday('daily', SATURDAY, 0), true);
    assert.equal(shouldRemindToday('daily', SUNDAY, 0), true);
  });

  test('weekdays pula sábado e domingo', () => {
    assert.equal(shouldRemindToday('weekdays', MONDAY, 0), true);
    assert.equal(shouldRemindToday('weekdays', SATURDAY, 0), false);
    assert.equal(shouldRemindToday('weekdays', SUNDAY, 0), false);
  });

  test('few_times_week só segunda/quarta/sexta', () => {
    assert.equal(shouldRemindToday('few_times_week', MONDAY, 0), true);
    assert.equal(shouldRemindToday('few_times_week', WEDNESDAY, 0), true);
    assert.equal(shouldRemindToday('few_times_week', SATURDAY, 0), false);
  });

  test('abaixo do limiar de backoff, a cadência manda sozinha', () => {
    for (let missed = 0; missed < BACKOFF_THRESHOLD; missed++) {
      assert.equal(shouldRemindToday('daily', MONDAY, missed), true);
    }
  });

  test('no limiar de backoff, espaça em dias alternados mesmo com cadência diária', () => {
    const evenDay = new Date('2026-08-04T19:00:00Z'); // dia 4 (par)
    const oddDay = new Date('2026-08-05T19:00:00Z'); // dia 5 (ímpar)
    assert.equal(shouldRemindToday('daily', evenDay, BACKOFF_THRESHOLD), true);
    assert.equal(shouldRemindToday('daily', oddDay, BACKOFF_THRESHOLD), false);
  });
});

describe('buildReminderMessage', () => {
  test('varia o texto por tom quando engajado', () => {
    const direct = buildReminderMessage('direct', 0);
    const friendly = buildReminderMessage('friendly', 0);
    const motivational = buildReminderMessage('motivational', 0);
    assert.notEqual(direct.text, friendly.text);
    assert.notEqual(friendly.text, motivational.text);
    for (const msg of [direct, friendly, motivational]) {
      assert.equal(msg.buttons[0]?.data, 'menu:checkin');
    }
  });

  test('acima do limiar de backoff, ignora o tom e usa mensagem sem cobrança', () => {
    const a = buildReminderMessage('direct', BACKOFF_THRESHOLD);
    const b = buildReminderMessage('motivational', BACKOFF_THRESHOLD);
    assert.equal(a.text, b.text);
    assert.match(a.text, /sem pressão/i);
  });
});
