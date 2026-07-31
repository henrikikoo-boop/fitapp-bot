import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { parseWhatsAppWebhook, verifyWhatsAppSignature, type WhatsAppWebhookBody } from './whatsapp.js';

const APP_SECRET = 'test-app-secret'; // igual ao de .env.test

function sign(body: Buffer, secret = APP_SECRET): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
}

describe('verifyWhatsAppSignature', () => {
  const body = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account' }));

  test('aceita assinatura correta', () => {
    assert.equal(verifyWhatsAppSignature(body, sign(body)), true);
  });

  test('rejeita assinatura de outro segredo', () => {
    assert.equal(verifyWhatsAppSignature(body, sign(body, 'segredo-errado')), false);
  });

  test('rejeita corpo adulterado', () => {
    const signature = sign(body);
    const tampered = Buffer.from(JSON.stringify({ object: 'forjado' }));
    assert.equal(verifyWhatsAppSignature(tampered, signature), false);
  });

  test('rejeita header ausente', () => {
    assert.equal(verifyWhatsAppSignature(body, undefined), false);
  });

  test('rejeita header sem o prefixo sha256=', () => {
    assert.equal(verifyWhatsAppSignature(body, 'abc123'), false);
  });

  test('rejeita assinatura de tamanho diferente sem estourar', () => {
    // timingSafeEqual lança se os buffers têm tamanhos distintos; a checagem
    // de comprimento tem que vir antes.
    assert.doesNotThrow(() => verifyWhatsAppSignature(body, 'sha256=abc'));
    assert.equal(verifyWhatsAppSignature(body, 'sha256=abc'), false);
  });
});

describe('parseWhatsAppWebhook', () => {
  test('extrai mensagem de texto com nome do contato', () => {
    const body: WhatsAppWebhookBody = {
      entry: [
        {
          id: 'e1',
          changes: [
            {
              field: 'messages',
              value: {
                contacts: [{ wa_id: '5511999999999', profile: { name: 'Maria' } }],
                messages: [
                  {
                    from: '5511999999999',
                    id: 'wamid.1',
                    timestamp: '1780000000',
                    type: 'text',
                    text: { body: 'oi' },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const msgs = parseWhatsAppWebhook(body);
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0]!.channel, 'whatsapp');
    assert.equal(msgs[0]!.externalId, '5511999999999');
    assert.equal(msgs[0]!.displayName, 'Maria');
    assert.equal(msgs[0]!.text, 'oi');
  });

  test('extrai id do botão interativo como callbackData', () => {
    const body: WhatsAppWebhookBody = {
      entry: [
        {
          id: 'e1',
          changes: [
            {
              field: 'messages',
              value: {
                messages: [
                  {
                    from: '5511999999999',
                    id: 'wamid.2',
                    timestamp: '1780000000',
                    type: 'interactive',
                    interactive: {
                      type: 'button_reply',
                      button_reply: { id: 'menu:checkin', title: 'Check-in' },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    assert.equal(parseWhatsAppWebhook(body)[0]!.callbackData, 'menu:checkin');
  });

  test('ignora notificações de status (entregue/lido)', () => {
    const body: WhatsAppWebhookBody = {
      entry: [
        {
          id: 'e1',
          changes: [
            { field: 'messages', value: { statuses: [{ id: 'wamid.1', status: 'delivered' }] } },
          ],
        },
      ],
    };
    assert.deepEqual(parseWhatsAppWebhook(body), []);
  });

  test('lida com várias mensagens no mesmo webhook', () => {
    const mk = (from: string, id: string) => ({
      from, id, timestamp: '1780000000', type: 'text', text: { body: 'oi' },
    });
    const body: WhatsAppWebhookBody = {
      entry: [
        {
          id: 'e1',
          changes: [
            { field: 'messages', value: { messages: [mk('5511111111111', 'a'), mk('5522222222222', 'b')] } },
          ],
        },
      ],
    };
    assert.equal(parseWhatsAppWebhook(body).length, 2);
  });

  test('não estoura com corpo vazio ou malformado', () => {
    assert.deepEqual(parseWhatsAppWebhook({}), []);
    assert.deepEqual(parseWhatsAppWebhook({ entry: [] }), []);
    assert.deepEqual(parseWhatsAppWebhook({ entry: [{ id: 'e1' }] }), []);
  });
});
