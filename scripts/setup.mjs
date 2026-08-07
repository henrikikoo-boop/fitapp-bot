#!/usr/bin/env node
/**
 * Configuração automática de tudo que normalmente seria feito na mão.
 *
 * Existe por um motivo: a parte que sobra depois do código pronto é clicar em
 * quatro painéis diferentes, copiar identificadores e colar em lugares certos.
 * É onde se perde uma tarde e onde nascem os erros silenciosos. Isto faz o
 * mesmo trabalho pela API, em um comando, e é seguro rodar de novo.
 *
 *   node scripts/setup.mjs            # aplica tudo
 *   node scripts/setup.mjs --dry-run  # só mostra o que faria
 *
 * Lê o .env. Não pede senha de conta nenhuma — só as chaves de API que já
 * estão lá.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { ROOT, loadEnv, pgConfig } from './_shared.mjs';

const root = ROOT;
const DRY = process.argv.includes('--dry-run');

await loadEnv();

const ok = (m) => console.log(`  \x1b[32m✓\x1b[0m ${m}`);
const skip = (m) => console.log(`  \x1b[90m·\x1b[0m ${m}`);
const warn = (m) => console.log(`  \x1b[33m!\x1b[0m ${m}`);
const fail = (m) => console.log(`  \x1b[31m✗\x1b[0m ${m}`);
const head = (m) => console.log(`\n\x1b[1m${m}\x1b[0m`);

let problems = 0;

// -----------------------------------------------------------------------------
// 1. Banco de dados
// -----------------------------------------------------------------------------

head('1. Banco de dados');

if (!process.env.DATABASE_URL) {
  fail('DATABASE_URL ausente — pule para o Supabase e volte depois');
  problems++;
} else if (DRY) {
  skip('aplicaria as migrações e o seed');
} else {
  const { default: pg } = await import('pg');
  const client = new pg.Client(pgConfig());

  try {
    await client.connect();
    await client.query(`
      create table if not exists schema_migrations (
        filename text primary key, applied_at timestamptz not null default now())
    `);

    const { readdir } = await import('node:fs/promises');
    const dir = path.join(root, 'db', 'migrations');
    const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
    const { rows } = await client.query('select filename from schema_migrations');
    const done = new Set(rows.map((r) => r.filename));

    let applied = 0;
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await readFile(path.join(dir, file), 'utf8');
      await client.query('begin');
      await client.query(sql);
      await client.query('insert into schema_migrations (filename) values ($1)', [file]);
      await client.query('commit');
      applied++;
    }

    await client.query(await readFile(path.join(root, 'db', 'seed.sql'), 'utf8'));
    ok(applied ? `${applied} migração(ões) aplicada(s) + seed` : 'banco já estava em dia + seed');
  } catch (err) {
    await client.query('rollback').catch(() => {});
    fail(`banco: ${err.message}`);
    problems++;
  } finally {
    await client.end().catch(() => {});
  }
}

// -----------------------------------------------------------------------------
// 2. Storage (fotos de progresso)
// -----------------------------------------------------------------------------

head('2. Storage — fotos de progresso');

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  warn('Supabase não configurado; fotos de progresso ficarão indisponíveis');
} else if (DRY) {
  skip('criaria o bucket privado "progress-photos"');
} else {
  const { createClient } = await import('@supabase/supabase-js');
  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  const { data: buckets } = await sb.storage.listBuckets();
  const exists = buckets?.some((b) => b.name === 'progress-photos');

  if (exists) {
    ok('bucket "progress-photos" já existe');
  } else {
    // Privado de propósito: foto de progresso é dado sensível de saúde.
    const { error } = await sb.storage.createBucket('progress-photos', {
      public: false,
      fileSizeLimit: 8 * 1024 * 1024,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'],
    });
    if (error) {
      fail(`bucket: ${error.message}`);
      problems++;
    } else {
      ok('bucket privado "progress-photos" criado');
    }
  }
}

// -----------------------------------------------------------------------------
// 2b. Storage (importação de estratégia — Fase 6)
// -----------------------------------------------------------------------------

head('2b. Storage — importação de estratégia');

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  warn('Supabase não configurado; importação de estratégia ficará indisponível');
} else if (DRY) {
  skip('criaria o bucket privado "strategy-imports"');
} else {
  const { createClient } = await import('@supabase/supabase-js');
  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  const { data: buckets } = await sb.storage.listBuckets();
  const exists = buckets?.some((b) => b.name === 'strategy-imports');

  if (exists) {
    ok('bucket "strategy-imports" já existe');
  } else {
    // Privado: o plano importado pode ter nome de profissional e dados de saúde.
    const { error } = await sb.storage.createBucket('strategy-imports', {
      public: false,
      fileSizeLimit: 12 * 1024 * 1024,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'],
    });
    if (error) {
      fail(`bucket: ${error.message}`);
      problems++;
    } else {
      ok('bucket privado "strategy-imports" criado');
    }
  }
}

// -----------------------------------------------------------------------------
// 3. Stripe — produtos, preços e webhook
// -----------------------------------------------------------------------------

head('3. Stripe — produtos, preços e webhook');

if (!process.env.STRIPE_SECRET_KEY) {
  warn('STRIPE_SECRET_KEY ausente; pagamentos ficam desligados (o resto funciona)');
} else if (DRY) {
  skip('criaria os produtos, os preços e o endpoint de webhook');
} else {
  const { default: Stripe } = await import('stripe');
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' });
  const { default: pg } = await import('pg');

  const client = new pg.Client(pgConfig());

  try {
    await client.connect();
    const { rows: products } = await client.query(
      'select code, name, description, amount_cents, currency, stripe_price_id from products where active',
    );

    for (const p of products) {
      if (p.stripe_price_id) {
        // Confirma que o preço ainda existe: um price_id de outra conta Stripe
        // só apareceria como falha no checkout, muito mais tarde.
        try {
          await stripe.prices.retrieve(p.stripe_price_id);
          skip(`${p.code}: preço já configurado`);
          continue;
        } catch {
          warn(`${p.code}: price_id inválido nesta conta; recriando`);
        }
      }

      // `lookup_key` torna a operação idempotente entre execuções.
      const existing = await stripe.prices.list({ lookup_keys: [p.code], limit: 1 });
      let price = existing.data[0];

      if (!price) {
        const product = await stripe.products.create({
          name: p.name,
          description: p.description ?? undefined,
          metadata: { code: p.code },
        });
        price = await stripe.prices.create({
          product: product.id,
          unit_amount: p.amount_cents,
          currency: p.currency,
          recurring: { interval: 'month' },
          lookup_key: p.code,
        });
      }

      await client.query('update products set stripe_price_id = $1 where code = $2', [
        price.id,
        p.code,
      ]);
      ok(`${p.code}: ${(p.amount_cents / 100).toFixed(2)} ${p.currency.toUpperCase()} → ${price.id}`);
    }

    // Catálogo comercial novo. Aluno PRO é gratuito e não precisa de Price.
    const { rows: catalogPlans } = await client.query(
      "select code, name, description, price_cents, currency, stripe_price_id from billing_plans where active and price_cents > 0",
    );
    for (const p of catalogPlans) {
      if (p.stripe_price_id) {
        try {
          await stripe.prices.retrieve(p.stripe_price_id);
          skip(`${p.code}: preço do catálogo já configurado`);
          continue;
        } catch {
          warn(`${p.code}: price_id do catálogo inválido nesta conta; recriando`);
        }
      }
      const existing = await stripe.prices.list({ lookup_keys: [`cadia_${p.code}`], limit: 1 });
      let price = existing.data[0];
      if (!price) {
        const product = await stripe.products.create({ name: p.name, description: p.description ?? undefined, metadata: { code: p.code, catalog: 'billing_plans' } });
        price = await stripe.prices.create({ product: product.id, unit_amount: p.price_cents, currency: p.currency, recurring: { interval: 'month' }, lookup_key: `cadia_${p.code}` });
      }
      await client.query('update billing_plans set stripe_product_id = $1, stripe_price_id = $2 where code = $3 and active', [typeof price.product === 'string' ? price.product : price.product?.id ?? null, price.id, p.code]);
      ok(`${p.code}: ${(p.price_cents / 100).toFixed(2)} ${p.currency.toUpperCase()} → ${price.id}`);
    }

    // --- webhook ---
    const publicUrl = process.env.PUBLIC_URL?.replace(/\/$/, '');
    if (!publicUrl) {
      warn('PUBLIC_URL ausente; endpoint de webhook não criado');
    } else {
      const url = `${publicUrl}/webhooks/stripe`;
      const events = [
        'checkout.session.completed',
        'customer.subscription.created',
        'customer.subscription.updated',
        'customer.subscription.deleted',
        'invoice.paid',
        'invoice.payment_failed',
        'charge.refunded',
        'charge.dispute.created',
        'charge.dispute.closed',
      ];

      const list = await stripe.webhookEndpoints.list({ limit: 100 });
      const found = list.data.find((e) => e.url === url);

      if (found) {
        await stripe.webhookEndpoints.update(found.id, { enabled_events: events });
        ok(`webhook já existia em ${url} (eventos atualizados)`);
        warn('o signing secret só aparece na criação — se não tiver o whsec_, apague o endpoint no painel e rode de novo');
      } else {
        const created = await stripe.webhookEndpoints.create({
          url,
          enabled_events: events,
          description: 'Cadia',
        });
        ok(`webhook criado em ${url}`);
        console.log(`\n    \x1b[1mCole no .env:\x1b[0m  STRIPE_WEBHOOK_SECRET=${created.secret}\n`);
      }
    }
  } catch (err) {
    fail(`stripe: ${err.message}`);
    problems++;
  } finally {
    await client.end().catch(() => {});
  }
}

// -----------------------------------------------------------------------------
// 4. Telegram — webhook e menu de comandos
// -----------------------------------------------------------------------------

head('4. Telegram');

if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_WEBHOOK_SECRET) {
  warn('Telegram não configurado (falta token ou segredo de webhook)');
} else if (DRY) {
  skip('registraria o webhook e o menu de comandos');
} else {
  const api = `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}`;
  const publicUrl = process.env.PUBLIC_URL?.replace(/\/$/, '');

  try {
    if (publicUrl) {
      const res = await fetch(`${api}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: `${publicUrl}/webhooks/telegram`,
          secret_token: process.env.TELEGRAM_WEBHOOK_SECRET,
          allowed_updates: ['message', 'callback_query'],
        }),
      });
      const json = await res.json();
      if (json.ok) ok(`webhook em ${publicUrl}/webhooks/telegram`);
      else {
        fail(`webhook: ${json.description}`);
        problems++;
      }
    } else {
      warn('PUBLIC_URL ausente; webhook não registrado');
    }

    const commands = [
      ['menu', 'Abrir o menu'],
      ['checkin', 'Check-in do dia'],
      ['peso', 'Registrar peso'],
      ['medidas', 'Registrar medidas'],
      ['dieta', 'Ver minha dieta'],
      ['treino', 'Ver meu treino'],
      ['progresso', 'Meu progresso'],
      ['anamnese', 'Refazer anamnese'],
      ['perfil', 'Meus dados'],
      ['planos', 'Ver e assinar planos'],
      ['assinatura', 'Faturas e cancelamento'],
      ['convite', 'Entrar com codigo de professor'],
      ['ajuda', 'Ajuda'],
      ['apagar', 'Excluir meus dados'],
    ];

    const cmdRes = await fetch(`${api}/setMyCommands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        commands: commands.map(([command, description]) => ({ command, description })),
      }),
    });
    const cmdJson = await cmdRes.json();
    if (cmdJson.ok) ok(`${commands.length} comandos no menu do bot`);
    else warn(`menu de comandos: ${cmdJson.description}`);
  } catch (err) {
    fail(`telegram: ${err.message}`);
    problems++;
  }
}

// -----------------------------------------------------------------------------
// Resumo
// -----------------------------------------------------------------------------

head('Resumo');

if (DRY) {
  console.log('  Execução simulada. Rode sem --dry-run para aplicar.\n');
  process.exit(0);
}

if (problems === 0) {
  console.log(`
  \x1b[32mTudo configurado.\x1b[0m

  Próximos passos:
    1. Se apareceu um STRIPE_WEBHOOK_SECRET acima, cole no .env e reinicie.
    2. Crie o primeiro coach:
       node scripts/create-coach.mjs "Nome" email@dominio.com "Nutricionista" "CRN-3 123"
    3. Confira tudo:
       node scripts/doctor.mjs
`);
} else {
  console.log(`
  \x1b[31m${problems} item(ns) com problema.\x1b[0m Corrija o que está marcado com ✗ e rode de novo —
  este script é seguro para repetir: nada é duplicado.
`);
  process.exit(1);
}
