import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  createEvolutionAdapter,
  parseEvolutionWebhook,
  parseWhatsAppWebhook,
  verifyEvolutionWebhook,
  verifyWhatsAppSignature,
  type WhatsAppWebhookBody,
} from './whatsapp.js';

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

describe('parseEvolutionWebhook', () => {
  test('converte messages.upsert da Evolution sem processar mensagens próprias', () => {
    const messages = parseEvolutionWebhook({
      event: 'messages.upsert',
      data: {
        key: { id: 'evo-1', remoteJid: '5511999999999@s.whatsapp.net', fromMe: false },
        pushName: 'João',
        message: { conversation: 'oi' },
      },
    });
    assert.equal(messages.length, 1);
    assert.equal(messages[0]!.externalId, '5511999999999');
    assert.equal(messages[0]!.displayName, 'João');
    assert.equal(messages[0]!.text, 'oi');
    assert.deepEqual(parseEvolutionWebhook({ data: { key: { remoteJid: '1@s.whatsapp.net', fromMe: true }, message: { conversation: 'loop' } } }), []);
  });

  test('ignora grupos e status broadcasts para não criar alunos por engano', () => {
    assert.deepEqual(parseEvolutionWebhook({
      event: 'messages.upsert',
      data: { key: { remoteJid: '120363@g.us' }, message: { conversation: 'grupo' } },
    }), []);
    assert.deepEqual(parseEvolutionWebhook({
      event: 'messages.upsert',
      data: { key: { remoteJid: 'status@broadcast' }, message: { conversation: 'status' } },
    }), []);
  });

  test('aceita a grafia de evento usada por configurações Evolution', () => {
    assert.equal(parseEvolutionWebhook({
      event: 'MESSAGES_UPSERT',
      data: { key: { remoteJid: '5511999999999@s.whatsapp.net' }, message: { conversation: 'oi' } },
    }).length, 1);
  });
});

describe('verifyEvolutionWebhook', () => {
  test('aceita o segredo de header customizado ou a apikey do envelope Evolution', () => {
    const credentials = { webhookSecret: 'custom-secret', apiKey: 'instance-api-key' };
    assert.equal(verifyEvolutionWebhook('custom-secret', undefined, credentials), true);
    assert.equal(verifyEvolutionWebhook(undefined, 'instance-api-key', credentials), true);
    assert.equal(verifyEvolutionWebhook('wrong', 'wrong', credentials), false);
  });
});

describe('adapter da Evolution API', () => {
  test('mapeia envio de texto para o endpoint sendText usando transporte mockado', async () => {
    const calls: { input: string | URL; init?: RequestInit }[] = [];
    const adapter = createEvolutionAdapter({
      apiUrl: 'https://evolution.example.test/',
      apiKey: 'test-evolution-key',
      instance: 'cadia-test',
      fetcher: async (input, init) => {
        calls.push({ input, init });
        return new Response(JSON.stringify({ key: { id: 'evo-out-1' } }), { status: 200 });
      },
    });

    const result = await adapter.send('5511999999999', {
      text: 'Escolha uma opção',
      buttons: [{ label: 'Check-in', data: 'menu:checkin' }],
    });

    assert.equal(result.providerMessageId, 'evo-out-1');
    assert.equal(calls[0]?.input, 'https://evolution.example.test/message/sendText/cadia-test');
    assert.equal(new Headers(calls[0]?.init?.headers).get('apikey'), 'test-evolution-key');
    assert.deepEqual(JSON.parse(String(calls[0]?.init?.body)), {
      number: '5511999999999',
      text: 'Escolha uma opção\n\n1. Check-in',
      delay: 0,
    });
  });

  test('propaga erro HTTP sem expor a chave de API', async () => {
    const adapter = createEvolutionAdapter({
      apiUrl: 'https://evolution.example.test',
      apiKey: 'secret-key',
      instance: 'cadia-test',
      fetcher: async () => new Response(JSON.stringify({ message: 'instance unavailable' }), { status: 503 }),
    });
    await assert.rejects(() => adapter.send('5511999999999', { text: 'oi' }), /instance unavailable/);
  });

  test('envia documento base64 para o endpoint sendMedia', async () => {
    const calls: { input: string | URL; init?: RequestInit }[] = [];
    const adapter = createEvolutionAdapter({
      apiUrl: 'https://evolution.example.test/',
      apiKey: 'test-evolution-key',
      instance: 'cadia-test',
      fetcher: async (input, init) => {
        calls.push({ input, init });
        return new Response(JSON.stringify({ key: { id: 'evo-doc-1' } }), { status: 200 });
      },
    });

    const result = await adapter.send('5511999999999', {
      text: 'relatório',
      document: { filename: 'relatorio.pdf', content: Buffer.from('%PDF-dados'), mimeType: 'application/pdf' },
    });

    assert.equal(result.providerMessageId, 'evo-doc-1');
    assert.equal(calls[0]?.input, 'https://evolution.example.test/message/sendMedia/cadia-test');
    const body = JSON.parse(String(calls[0]?.init?.body));
    assert.equal(body.mediatype, 'document');
    assert.equal(body.fileName, 'relatorio.pdf');
    assert.equal(body.media, Buffer.from('%PDF-dados').toString('base64'));
  });
});
