import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';

/**
 * Verificação de assinatura do webhook do Stripe.
 *
 * Usa o próprio SDK para gerar assinaturas válidas, então o que é exercitado
 * é o mesmo caminho de código que roda em produção — não uma imitação dele.
 * Sem isto, um segredo trocado ou um corpo re-serializado só apareceria como
 * "pagamento não liberou acesso", que é caríssimo de diagnosticar depois.
 */

const SECRET = 'whsec_teste_naoreal_000000000000000000';

function signedRequest(payload: object, opts: { secret?: string; timestamp?: number } = {}) {
  const body = JSON.stringify(payload);
  const header = Stripe.webhooks.generateTestHeaderString({
    payload: body,
    secret: opts.secret ?? SECRET,
    timestamp: opts.timestamp,
  });
  return { body, header };
}

const stripe = new Stripe('sk_test_naoreal', { apiVersion: '2024-06-20' });

const CHECKOUT_EVENT = {
  id: 'evt_teste_1',
  object: 'event',
  type: 'checkout.session.completed',
  data: {
    object: {
      id: 'cs_teste_1',
      object: 'checkout.session',
      client_reference_id: '11111111-1111-1111-1111-111111111111',
      customer: 'cus_teste',
      subscription: 'sub_teste',
      metadata: { student_id: '11111111-1111-1111-1111-111111111111' },
    },
  },
};

describe('assinatura do webhook do Stripe', () => {
  test('aceita corpo assinado corretamente', () => {
    const { body, header } = signedRequest(CHECKOUT_EVENT);
    const event = stripe.webhooks.constructEvent(Buffer.from(body), header, SECRET);

    assert.equal(event.id, 'evt_teste_1');
    assert.equal(event.type, 'checkout.session.completed');
  });

  test('recusa assinatura gerada com outro segredo', () => {
    const { body, header } = signedRequest(CHECKOUT_EVENT, { secret: 'whsec_outro_segredo' });
    assert.throws(
      () => stripe.webhooks.constructEvent(Buffer.from(body), header, SECRET),
      /signature/i,
      'segredo errado é o erro mais comum de configuração — precisa falhar alto',
    );
  });

  test('recusa corpo adulterado depois de assinado', () => {
    const { body, header } = signedRequest(CHECKOUT_EVENT);
    const tampered = body.replace('cs_teste_1', 'cs_forjado');

    assert.throws(
      () => stripe.webhooks.constructEvent(Buffer.from(tampered), header, SECRET),
      /signature/i,
    );
  });

  test('recusa assinatura antiga (proteção contra replay)', () => {
    const oldTimestamp = Math.floor(Date.now() / 1000) - 3600;
    const { body, header } = signedRequest(CHECKOUT_EVENT, { timestamp: oldTimestamp });

    assert.throws(
      () => stripe.webhooks.constructEvent(Buffer.from(body), header, SECRET, 300),
      /timestamp/i,
    );
  });

  test('recusa header ausente ou malformado', () => {
    const { body } = signedRequest(CHECKOUT_EVENT);
    assert.throws(() => stripe.webhooks.constructEvent(Buffer.from(body), '', SECRET));
    assert.throws(() => stripe.webhooks.constructEvent(Buffer.from(body), 'lixo', SECRET));
  });

  /**
   * A assinatura cobre os bytes exatos que vieram na rede.
   *
   * Um round-trip JSON.parse → JSON.stringify costuma devolver bytes idênticos,
   * o que dá uma falsa sensação de segurança: funciona em teste e quebra em
   * produção quando o corpo chega com formatação diferente da esperada.
   * Qualquer divergência de bytes — um espaço a mais que seja — invalida.
   * É por isso que o servidor guarda o Buffer cru em `rawBody` em vez de
   * re-serializar o objeto já parseado.
   */
  test('qualquer diferença de bytes invalida a assinatura', () => {
    const { body, header } = signedRequest(CHECKOUT_EVENT);

    const variantes: [string, string][] = [
      ['identado', JSON.stringify(JSON.parse(body), null, 2)],
      ['espaço à frente', ` ${body}`],
      ['quebra de linha ao fim', `${body}\n`],
    ];

    for (const [nome, corpo] of variantes) {
      assert.notEqual(corpo, body, `variante "${nome}" não difere do original`);
      assert.throws(
        () => stripe.webhooks.constructEvent(Buffer.from(corpo), header, SECRET),
        /signature/i,
        `variante "${nome}" deveria ser recusada`,
      );
    }
  });

  /** Confirma o contraponto: os bytes originais continuam válidos. */
  test('os bytes originais permanecem válidos', () => {
    const { body, header } = signedRequest(CHECKOUT_EVENT);
    assert.doesNotThrow(() =>
      stripe.webhooks.constructEvent(Buffer.from(body), header, SECRET),
    );
  });
});

describe('formato dos eventos tratados', () => {
  /** Os tipos que o endpoint precisa reconhecer, conforme a doc de instalação. */
  const HANDLED = [
    'checkout.session.completed',
    'customer.subscription.created',
    'customer.subscription.updated',
    'customer.subscription.deleted',
    'invoice.paid',
    'invoice.payment_failed',
  ];

  test('todo evento documentado é assinável e verificável', () => {
    for (const type of HANDLED) {
      const payload = { ...CHECKOUT_EVENT, id: `evt_${type}`, type };
      const { body, header } = signedRequest(payload);
      const event = stripe.webhooks.constructEvent(Buffer.from(body), header, SECRET);
      assert.equal(event.type, type);
    }
  });
});
