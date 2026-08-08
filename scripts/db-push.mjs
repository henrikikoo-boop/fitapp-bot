#!/usr/bin/env node
/**
 * Aplica as migrações no Postgres do Supabase.
 *
 * Usa a connection string direta (DATABASE_URL), não a API REST: DDL e RLS
 * precisam de conexão SQL. Cada arquivo roda dentro de uma transação e é
 * registrado em `schema_migrations`, então rodar duas vezes é seguro.
 *
 *   node scripts/db-push.mjs          aplica as migrações pendentes
 *   node scripts/db-push.mjs --seed   aplica e depois roda db/seed.sql
 */

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { ROOT, loadEnv, pgConfig } from './_shared.mjs';

await loadEnv();

const root = ROOT;

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error(
    '\nDATABASE_URL não definida.\n\n' +
      'Pegue em: Supabase → Project Settings → Database → Connection string → URI\n' +
      'Exemplo: postgresql://postgres:SENHA@db.xxxx.supabase.co:5432/postgres\n',
  );
  process.exit(1);
}

let pg;
try {
  pg = await import('pg');
} catch {
  console.error('\nFalta a dependência `pg`. Rode: npm install pg --workspace apps/server\n');
  process.exit(1);
}

const client = new pg.default.Client(pgConfig(DATABASE_URL));

await client.connect();

await client.query(`
  create table if not exists schema_migrations (
    filename    text primary key,
    applied_at  timestamptz not null default now()
  )
`);

const migrationsDir = path.join(root, 'db', 'migrations');
const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();

/**
 * Migrações "pinned": NUNCA são aplicadas por este script.
 *
 * Política de 07/08/2026 (decisão 1 do plano do bot): as migrações
 * 0026–0028 removem o modelo "aluno × professor" (coaches, invite_codes,
 * agenda, sync, billing_connected_accounts). Elas permanecem no repositório
 * como referência, mas a base de produção mantém essas tabelas (somente
 * leitura/reporting) — sem migração destrutiva.
 *
 * Antes de qualquer mudança aqui: atualizar docs/refactor.md (seção de
 * migrações) e confirmar com o dono do produto.
 */
const PINNED = new Set([
  '0026_remove_professional_flow.sql',
  '0027_drop_orphan_coach_id_columns.sql',
  '0028_drop_redeem_student_invite.sql',
]);

const { rows: applied } = await client.query('select filename from schema_migrations');
const done = new Set(applied.map((r) => r.filename));

let count = 0;
for (const file of files) {
  if (PINNED.has(file)) {
    console.log(`  - ${file} (PINNED — nunca aplica; política 07/08/2026)`);
    continue;
  }
  if (done.has(file)) {
    console.log(`  = ${file} (já aplicada)`);
    continue;
  }

  const sql = await readFile(path.join(migrationsDir, file), 'utf8');
  process.stdout.write(`  → ${file} … `);

  try {
    await client.query('begin');
    await client.query(sql);
    await client.query('insert into schema_migrations (filename) values ($1)', [file]);
    await client.query('commit');
    console.log('ok');
    count++;
  } catch (err) {
    await client.query('rollback');
    console.log('FALHOU');
    console.error(`\n${err.message}\n`);
    await client.end();
    process.exit(1);
  }
}

if (process.argv.includes('--seed')) {
  process.stdout.write('  → seed.sql … ');
  const sql = await readFile(path.join(root, 'db', 'seed.sql'), 'utf8');
  await client.query(sql);
  console.log('ok');
}

await client.end();
console.log(`\n${count} migração(ões) aplicada(s). Banco em dia.\n`);
