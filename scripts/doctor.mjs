#!/usr/bin/env node
/**
 * Diagnóstico completo. Verifica cada integração de verdade — não só se a
 * variável existe, mas se a credencial funciona.
 *
 *   node scripts/doctor.mjs
 *
 * Cada falha vem com a causa provável e o que fazer. É a diferença entre
 * "o bot não responde" e "o token do Telegram está inválido, gere outro no
 * @BotFather".
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { ROOT, loadEnv, pgConfig } from './_shared.mjs';

const root = ROOT;

await loadEnv();

const results = [];
const check = (name, status, detail, fix) => results.push({ name, status, detail, fix });

// --- Supabase ----------------------------------------------------------------

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  check('Supabase', 'fail', 'SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY ausente',
    'Project Settings → API, no painel do Supabase');
} else {
  try {
    const { createClient } = await import('@supabase/supabase-js');
    const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });

    const { error } = await sb.from('products').select('code').limit(1);
    if (error) {
      check('Supabase', 'fail', error.message,
        error.message.includes('does not exist')
          ? 'rode: node scripts/setup.mjs'
          : 'confira a service_role key');
    } else {
      check('Supabase', 'ok', 'conectado, tabelas presentes');
    }

    const { data: buckets } = await sb.storage.listBuckets();
    if (buckets?.some((b) => b.name === 'progress-photos')) {
      const bucket = buckets.find((b) => b.name === 'progress-photos');
      check('Storage', bucket.public ? 'warn' : 'ok',
        bucket.public ? 'bucket está PÚBLICO' : 'bucket privado, correto',
        bucket.public ? 'torne privado: foto de progresso é dado de saúde' : undefined);
    } else {
      check('Storage', 'warn', 'bucket "progress-photos" não existe',
        'rode: node scripts/setup.mjs');
    }
  } catch (err) {
    check('Supabase', 'fail', err.message, 'confira SUPABASE_URL');
  }
}

// --- Banco: migrações --------------------------------------------------------

if (process.env.DATABASE_URL) {
  try {
    const { default: pg } = await import('pg');
    const client = new pg.Client(pgConfig());
    await client.connect();

    const { rows } = await client.query(
      "select count(*)::int n from information_schema.tables where table_schema='public'",
    );
    const { rows: mig } = await client
      .query('select count(*)::int n from schema_migrations')
      .catch(() => ({ rows: [{ n: 0 }] }));

    // RLS ligada em toda tabela é a proteção central; sem ela, um coach
    // enxergaria os alunos de outro.
    const { rows: rls } = await client.query(`
      select count(*)::int n from pg_tables
      where schemaname = 'public' and rowsecurity = false
        and tablename <> 'schema_migrations'
    `);

    check('Migrações', mig[0].n >= 3 ? 'ok' : 'warn',
      `${mig[0].n} aplicada(s), ${rows[0].n} tabelas`,
      mig[0].n < 3 ? 'rode: node scripts/setup.mjs' : undefined);

    check('RLS', rls[0].n === 0 ? 'ok' : 'fail',
      rls[0].n === 0 ? 'ativa em todas as tabelas' : `${rls[0].n} tabela(s) SEM proteção`,
      rls[0].n > 0 ? 'reaplique db/migrations/0002_rls.sql' : undefined);

    const { rows: prods } = await client.query(
      'select count(*)::int n from products where active and stripe_price_id is not null',
    );
    check('Produtos', prods[0].n > 0 ? 'ok' : 'warn',
      `${prods[0].n} com preço configurado na Stripe`,
      prods[0].n === 0 ? 'rode: node scripts/setup.mjs' : undefined);

    const { rows: coaches } = await client.query(
      'select count(*)::int n from coaches where auth_user_id is not null',
    );
    check('Coaches', coaches[0].n > 0 ? 'ok' : 'warn',
      `${coaches[0].n} com login vinculado`,
      coaches[0].n === 0 ? 'rode: node scripts/create-coach.mjs "Nome" email@dominio.com' : undefined);

    await client.end();
  } catch (err) {
    check('Banco', 'fail', err.message, 'confira DATABASE_URL');
  }
} else {
  check('Banco', 'warn', 'DATABASE_URL ausente', 'necessária para migrações');
}

// --- Telegram ----------------------------------------------------------------

if (!process.env.TELEGRAM_BOT_TOKEN) {
  check('Telegram', 'warn', 'não configurado', 'crie um bot no @BotFather');
} else {
  try {
    const base = `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}`;
    const me = await (await fetch(`${base}/getMe`)).json();

    if (!me.ok) {
      check('Telegram', 'fail', me.description, 'token inválido — gere outro no @BotFather');
    } else {
      check('Telegram', 'ok', `@${me.result.username}`);

      const wh = await (await fetch(`${base}/getWebhookInfo`)).json();
      const info = wh.result ?? {};

      if (!info.url) {
        check('Webhook Telegram', 'fail', 'nenhum webhook registrado',
          'rode: node scripts/setup.mjs');
      } else if (info.last_error_message) {
        check('Webhook Telegram', 'fail', `${info.url} — ${info.last_error_message}`,
          'a URL precisa ser HTTPS e alcançável de fora');
      } else {
        check('Webhook Telegram', 'ok',
          `${info.url}${info.pending_update_count ? ` (${info.pending_update_count} pendentes)` : ''}`);
      }

      if (!process.env.TELEGRAM_WEBHOOK_SECRET) {
        check('Segredo do webhook', 'fail', 'TELEGRAM_WEBHOOK_SECRET ausente',
          'sem ele qualquer um pode forjar mensagens: openssl rand -hex 32');
      } else {
        check('Segredo do webhook', 'ok', 'configurado');
      }
    }
  } catch (err) {
    check('Telegram', 'fail', err.message);
  }
}

// --- Stripe ------------------------------------------------------------------

if (!process.env.STRIPE_SECRET_KEY) {
  check('Stripe', 'warn', 'não configurado', 'pagamentos ficam desligados');
} else {
  try {
    const { default: Stripe } = await import('stripe');
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' });
    const account = await stripe.accounts.retrieve();

    const live = process.env.STRIPE_SECRET_KEY.startsWith('sk_live');
    check('Stripe', 'ok',
      `${account.settings?.dashboard?.display_name ?? account.id} — modo ${live ? 'PRODUÇÃO' : 'teste'}`);

    if (!account.charges_enabled) {
      check('Stripe: cobranças', 'fail', 'conta ainda não pode receber',
        'complete a verificação no painel da Stripe');
    }

    const publicUrl = process.env.PUBLIC_URL?.replace(/\/$/, '');
    const endpoints = await stripe.webhookEndpoints.list({ limit: 100 });
    const match = endpoints.data.find((e) => e.url === `${publicUrl}/webhooks/stripe`);

    if (!match) {
      check('Webhook Stripe', 'fail', 'endpoint não encontrado para PUBLIC_URL',
        'rode: node scripts/setup.mjs');
    } else if (match.status !== 'enabled') {
      check('Webhook Stripe', 'fail', `endpoint ${match.status}`, 'reative no painel da Stripe');
    } else {
      check('Webhook Stripe', 'ok', `${match.enabled_events.length} eventos`);
    }

    if (!process.env.STRIPE_WEBHOOK_SECRET) {
      check('Segredo do webhook Stripe', 'fail', 'STRIPE_WEBHOOK_SECRET ausente',
        'sem ele todo evento é rejeitado e nenhum pagamento libera acesso');
    } else {
      check('Segredo do webhook Stripe', 'ok', 'configurado');
    }
  } catch (err) {
    check('Stripe', 'fail', err.message, 'chave inválida ou sem permissão');
  }
}

// --- IA ----------------------------------------------------------------------

if (!process.env.OPENROUTER_API_KEY) {
  check('IA', 'warn', 'não configurada', 'geração de dieta/treino fica desligada');
} else {
  try {
    const res = await fetch('https://openrouter.ai/api/v1/models', {
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` },
    });

    if (!res.ok) {
      check('IA', 'fail', `OpenRouter respondeu ${res.status}`, 'chave inválida ou sem crédito');
    } else {
      const { data } = await res.json();
      const model = process.env.AI_MODEL ?? 'anthropic/claude-3.5-haiku';
      const found = data?.some((m) => m.id === model);

      check('IA', found ? 'ok' : 'warn',
        found ? `${model} disponível` : `${model} NÃO existe no OpenRouter`,
        found ? undefined : 'confira AI_MODEL — o nome precisa ser exato');

      const budget = Number(process.env.AI_DAILY_BUDGET_CENTS ?? 0);
      check('Teto de gasto da IA', budget > 0 ? 'ok' : 'warn',
        budget > 0 ? `US$ ${(budget / 100).toFixed(2)}/dia` : 'sem teto configurado',
        budget > 0 ? undefined : 'defina AI_DAILY_BUDGET_CENTS para não haver surpresa na fatura');
    }
  } catch (err) {
    check('IA', 'fail', err.message);
  }
}

// --- WhatsApp ----------------------------------------------------------------

if (!process.env.WHATSAPP_PHONE_NUMBER_ID || !process.env.WHATSAPP_ACCESS_TOKEN) {
  check('WhatsApp', 'warn', 'não configurado', 'opcional — o Telegram funciona sozinho');
} else {
  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}`,
      { headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` } },
    );
    const json = await res.json();

    if (json.error) {
      check('WhatsApp', 'fail', json.error.message, 'token expirado ou sem permissão');
    } else {
      check('WhatsApp', 'ok', json.display_phone_number ?? json.id);
      if (!process.env.WHATSAPP_APP_SECRET) {
        check('Assinatura WhatsApp', 'fail', 'WHATSAPP_APP_SECRET ausente',
          'sem ele o webhook aceita mensagem forjada de qualquer origem');
      } else {
        check('Assinatura WhatsApp', 'ok', 'configurada');
      }
    }
  } catch (err) {
    check('WhatsApp', 'fail', err.message);
  }
}

// --- Servidor ----------------------------------------------------------------

if (process.env.PUBLIC_URL) {
  try {
    const res = await fetch(`${process.env.PUBLIC_URL.replace(/\/$/, '')}/health`, {
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const body = await res.json();
      const on = Object.entries(body.features ?? {}).filter(([, v]) => v).map(([k]) => k);
      check('Servidor', 'ok', `no ar — ativos: ${on.join(', ') || 'nenhum'}`);
    } else {
      check('Servidor', 'fail', `respondeu ${res.status}`, 'confira os logs');
    }
  } catch {
    check('Servidor', 'warn', 'não respondeu em PUBLIC_URL',
      'normal se ainda não subiu; obrigatório antes de usar os bots');
  }
}

// --- Relatório ---------------------------------------------------------------

const ICON = { ok: '\x1b[32m✓\x1b[0m', warn: '\x1b[33m!\x1b[0m', fail: '\x1b[31m✗\x1b[0m' };

console.log('\n\x1b[1mDiagnóstico do FitApp\x1b[0m\n');
for (const r of results) {
  console.log(`  ${ICON[r.status]} ${r.name.padEnd(26)} ${r.detail ?? ''}`);
  if (r.fix) console.log(`      \x1b[90m→ ${r.fix}\x1b[0m`);
}

const fails = results.filter((r) => r.status === 'fail').length;
const warns = results.filter((r) => r.status === 'warn').length;

console.log('');
if (fails === 0 && warns === 0) {
  console.log('  \x1b[32mTudo certo. Pode liberar para os alunos.\x1b[0m\n');
} else if (fails === 0) {
  console.log(`  \x1b[33m${warns} aviso(s).\x1b[0m Nada impede o funcionamento — confira se cada um é esperado.\n`);
} else {
  console.log(`  \x1b[31m${fails} problema(s)\x1b[0m e ${warns} aviso(s). Resolva os ✗ antes de liberar.\n`);
  process.exit(1);
}
