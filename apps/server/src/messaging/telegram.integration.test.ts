import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Testa o adapter do Telegram contra um servidor falso que fala o protocolo
 * real da Bot API.
 *
 * O que isso pega e o teste unitário não pegaria: método HTTP e caminho
 * errados, corpo mal montado, teclado inline fora do formato, e o caminho de
 * degradação quando o Telegram recusa o Markdown. Tudo sem tocar na rede.
 */

interface CapturedCall {
  method: string;
  path: string;
  body: Record<string, unknown>;
}

let server: http.Server;
let calls: CapturedCall[] = [];
/** Quando setado, a próxima chamada a sendMessage responde com este erro. */
let failNextWith: string | null = null;

before(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      calls.push({ method: req.method ?? '', path: req.url ?? '', body });

      res.setHeader('content-type', 'application/json');

      if (failNextWith && req.url?.endsWith('/sendMessage')) {
        const description = failNextWith;
        failNextWith = null;
        res.writeHead(400);
        res.end(JSON.stringify({ ok: false, error_code: 400, description }));
        return;
      }

      res.writeHead(200);
      res.end(JSON.stringify({ ok: true, result: { message_id: 4242 } }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;

  // O adapter monta a URL a partir desta constante; apontamos para o falso.
  process.env.TELEGRAM_API_BASE = `http://127.0.0.1:${port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('adapter do Telegram (protocolo real)', () => {
  let telegramAdapter: typeof import('./telegram.js')['telegramAdapter'];
  let parseTelegramUpdate: typeof import('./telegram.js')['parseTelegramUpdate'];

  before(async () => {
    const mod = await import('./telegram.js');
    telegramAdapter = mod.telegramAdapter;
    parseTelegramUpdate = mod.parseTelegramUpdate;
  });

  test('envia texto simples no formato da Bot API', async () => {
    calls = [];
    const result = await telegramAdapter.send('12345', { text: 'olá', parseMode: 'plain' });

    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.method, 'POST');
    assert.match(calls[0]!.path, /\/sendMessage$/);
    assert.equal(calls[0]!.body.chat_id, '12345');
    assert.equal(calls[0]!.body.text, 'olá');
    assert.equal(calls[0]!.body.parse_mode, undefined, 'texto puro não leva parse_mode');
    assert.equal(result.providerMessageId, '4242');
  });

  test('marca parse_mode quando o texto é markdown', async () => {
    calls = [];
    await telegramAdapter.send('12345', { text: '*negrito*', parseMode: 'markdown' });
    assert.equal(calls[0]!.body.parse_mode, 'Markdown');
  });

  test('monta teclado inline no formato aceito pela API', async () => {
    calls = [];
    await telegramAdapter.send('12345', {
      text: 'escolha',
      buttons: [
        { label: 'Sim', data: 'yes' },
        { label: 'Não', data: 'no' },
      ],
    });

    const markup = calls[0]!.body.reply_markup as { inline_keyboard: unknown[][] };
    assert.ok(Array.isArray(markup.inline_keyboard), 'precisa ser inline_keyboard');

    const flat = markup.inline_keyboard.flat() as { text: string; callback_data: string }[];
    assert.deepEqual(
      flat.map((b) => [b.text, b.callback_data]),
      [['Sim', 'yes'], ['Não', 'no']],
    );
  });

  test('trunca callback_data no limite de 64 bytes da API', async () => {
    calls = [];
    const longo = `plan:accept:${'x'.repeat(200)}`;
    await telegramAdapter.send('12345', {
      text: 'x',
      buttons: [{ label: 'Aceitar', data: longo }],
    });

    const markup = calls[0]!.body.reply_markup as { inline_keyboard: { callback_data: string }[][] };
    assert.ok(
      markup.inline_keyboard[0]![0]!.callback_data.length <= 64,
      'callback_data acima de 64 bytes é rejeitado pelo Telegram',
    );
  });

  test('reenvia como texto puro quando o Markdown é recusado', async () => {
    calls = [];
    // Mensagem de erro real do Telegram para markdown malformado.
    failNextWith = "Bad Request: can't parse entities: unexpected end of the entity";

    const result = await telegramAdapter.send('12345', {
      text: 'preço: R$ 10 *promoção',
      parseMode: 'markdown',
    });

    assert.equal(calls.length, 2, 'deveria tentar de novo sem formatação');
    assert.equal(calls[0]!.body.parse_mode, 'Markdown');
    assert.equal(calls[1]!.body.parse_mode, undefined, 'o reenvio vai sem parse_mode');
    assert.equal(calls[1]!.body.text, 'preço: R$ 10 *promoção');
    assert.equal(result.providerMessageId, '4242', 'a mensagem precisa chegar mesmo assim');
  });

  test('propaga erro que não é de formatação', async () => {
    calls = [];
    failNextWith = 'Forbidden: bot was blocked by the user';

    await assert.rejects(
      () => telegramAdapter.send('12345', { text: 'oi', parseMode: 'markdown' }),
      /blocked by the user/,
      'bloqueio pelo usuário não deve virar reenvio silencioso',
    );
    assert.equal(calls.length, 1, 'não deve tentar de novo');
  });

  test('Telegram não tem janela de atendimento', async () => {
    assert.equal(await telegramAdapter.canSendFreeform('12345'), true);
  });
});

describe('leitura de updates do Telegram', () => {
  let parse: typeof import('./telegram.js')['parseTelegramUpdate'];
  before(async () => {
    parse = (await import('./telegram.js')).parseTelegramUpdate;
  });

  test('lê mensagem de texto', () => {
    const msg = parse({
      update_id: 1,
      message: {
        message_id: 10,
        from: { id: 555, first_name: 'Ana', last_name: 'Souza' },
        chat: { id: 555 },
        text: '/menu',
      },
    });

    assert.equal(msg?.channel, 'telegram');
    assert.equal(msg?.externalId, '555');
    assert.equal(msg?.displayName, 'Ana Souza');
    assert.equal(msg?.text, '/menu');
  });

  test('lê clique de botão como callbackData', () => {
    const msg = parse({
      update_id: 2,
      callback_query: {
        id: 'cb1',
        from: { id: 555, first_name: 'Ana' },
        data: 'menu:checkin',
        message: { message_id: 10, chat: { id: 555 } },
      },
    });

    assert.equal(msg?.callbackData, 'menu:checkin');
    assert.equal(msg?.externalId, '555');
  });

  test('ignora update sem conteúdo aproveitável', () => {
    assert.equal(parse({ update_id: 3 }), null);
    assert.equal(
      parse({ update_id: 4, message: { message_id: 1, chat: { id: 1 } } }),
      null,
      'mensagem sem texto nem mídia não gera trabalho',
    );
  });

  test('usa o id do chat, não o do usuário, para responder', () => {
    // Em grupo os dois diferem; responder ao id do usuário mandaria no privado.
    const msg = parse({
      update_id: 5,
      callback_query: {
        id: 'cb2',
        from: { id: 777, first_name: 'Ana' },
        data: 'x',
        message: { message_id: 1, chat: { id: -100200300 } },
      },
    });
    assert.equal(msg?.externalId, '-100200300');
  });
});
