import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { nextLocalOccurrence } from './scheduler.js';

/**
 * O lembrete é agendado no fuso do aluno. Errar isto significa mandar
 * mensagem às 4 da manhã para alguém — o tipo de bug que faz desinstalar.
 */
describe('nextLocalOccurrence', () => {
  /** Hora local em um fuso, para conferir o resultado do ponto de vista do aluno. */
  function localHour(date: Date, timeZone: string): number {
    return Number(
      new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', hour12: false }).format(date),
    );
  }

  function localDay(date: Date, timeZone: string): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(date);
  }

  test('agenda para hoje quando o horário ainda não passou', () => {
    // 12:00 em São Paulo (15:00 UTC). Alvo 19h ainda vem.
    const now = new Date('2026-07-30T15:00:00Z');
    const at = nextLocalOccurrence('America/Sao_Paulo', 19, now);

    assert.equal(localHour(at, 'America/Sao_Paulo'), 19);
    assert.equal(localDay(at, 'America/Sao_Paulo'), '2026-07-30');
    assert.ok(at > now);
  });

  test('empurra para amanhã quando o horário já passou', () => {
    // 21:00 em São Paulo (00:00 UTC do dia seguinte). Alvo 19h já foi.
    const now = new Date('2026-07-31T00:00:00Z');
    const at = nextLocalOccurrence('America/Sao_Paulo', 19, now);

    assert.equal(localHour(at, 'America/Sao_Paulo'), 19);
    assert.equal(localDay(at, 'America/Sao_Paulo'), '2026-07-31');
    assert.ok(at > now);
  });

  test('respeita fusos diferentes para o mesmo instante', () => {
    const now = new Date('2026-07-30T12:00:00Z');

    const sp = nextLocalOccurrence('America/Sao_Paulo', 19, now);
    const acre = nextLocalOccurrence('America/Rio_Branco', 19, now);

    // Ambos são 19h locais, mas em instantes UTC diferentes — é exatamente
    // o comportamento que faltava quando o agendamento usava o fuso do servidor.
    assert.equal(localHour(sp, 'America/Sao_Paulo'), 19);
    assert.equal(localHour(acre, 'America/Rio_Branco'), 19);
    assert.notEqual(sp.getTime(), acre.getTime());
  });

  test('funciona em fuso do outro lado do meridiano', () => {
    const now = new Date('2026-07-30T12:00:00Z');
    const tokyo = nextLocalOccurrence('Asia/Tokyo', 19, now);
    assert.equal(localHour(tokyo, 'Asia/Tokyo'), 19);
    assert.ok(tokyo > now);
  });

  test('sempre devolve um instante no futuro', () => {
    const zones = ['America/Sao_Paulo', 'America/Rio_Branco', 'UTC', 'Asia/Tokyo', 'Europe/Lisbon'];
    // Varre as 24 horas do dia para não passar por sorte com um horário só.
    for (const zone of zones) {
      for (let h = 0; h < 24; h++) {
        const now = new Date(Date.UTC(2026, 6, 30, h, 30, 0));
        const at = nextLocalOccurrence(zone, 19, now);
        assert.ok(at > now, `${zone} às ${h}:30 UTC devolveu instante no passado`);
        // E nunca mais de ~25h à frente (margem para horário de verão).
        assert.ok(
          at.getTime() - now.getTime() < 26 * 3600_000,
          `${zone} às ${h}:30 UTC devolveu instante distante demais`,
        );
      }
    }
  });

  test('aceita horário alvo diferente de 19h', () => {
    const now = new Date('2026-07-30T15:00:00Z');
    const at = nextLocalOccurrence('America/Sao_Paulo', 8, now);
    assert.equal(localHour(at, 'America/Sao_Paulo'), 8);
  });
});
