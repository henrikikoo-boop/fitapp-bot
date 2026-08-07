#!/usr/bin/env node
/**
 * Cria o primeiro usuário (ou mais um) da Admin API.
 *
 * Token opaco, não sessão: gera 32 bytes aleatórios, mostra em claro só uma
 * vez neste terminal, e grava no banco apenas o hash sha256 — igual ao que
 * `requireAdmin` (api/admin/auth.ts) confere a cada request.
 *
 *   node scripts/create-admin.mjs "Nome" email@dominio.com operations
 *   node scripts/create-admin.mjs "Nome" email@dominio.com super_admin
 *
 * Lê DATABASE_URL do .env.
 */

import crypto from 'node:crypto';
import process from 'node:process';
import { loadEnv, pgConfig } from './_shared.mjs';

await loadEnv();

const [fullName, email, role = 'operations'] = process.argv.slice(2);

if (!fullName || !email) {
  console.error(`
Uso:
  node scripts/create-admin.mjs "<nome>" <email> [operations|super_admin]

Exemplo:
  node scripts/create-admin.mjs "Ana Souza" ana@cadia.app super_admin
`);
  process.exit(1);
}

if (role !== 'operations' && role !== 'super_admin') {
  console.error(`\nPapel inválido: ${role}. Use "operations" ou "super_admin".\n`);
  process.exit(1);
}

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error('\nDATABASE_URL não definida no .env.\n');
  process.exit(1);
}

let pg;
try {
  pg = await import('pg');
} catch {
  console.error('\nFalta a dependência `pg`. Rode: npm install pg --workspace apps/server\n');
  process.exit(1);
}

const token = crypto.randomBytes(32).toString('base64url');
const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

const client = new pg.default.Client(pgConfig(DATABASE_URL));
await client.connect();

try {
  const { rows } = await client.query(
    `insert into admin_users (email, full_name, role, token_hash)
     values ($1, $2, $3, $4)
     on conflict (email) do update set
       full_name = excluded.full_name,
       role = excluded.role,
       token_hash = excluded.token_hash,
       active = true
     returning id, email, role`,
    [email, fullName, role, tokenHash],
  );
  const admin = rows[0];

  console.log(`
✅ Admin criado/atualizado.

   Nome:  ${fullName}
   Email: ${admin.email}
   Papel: ${admin.role}
   ID:    ${admin.id}

   Token: ${token}
   ⚠️  Mostrado uma única vez — não fica salvo em claro em lugar nenhum.
       Use em: Authorization: Bearer ${token}
`);
} finally {
  await client.end();
}
