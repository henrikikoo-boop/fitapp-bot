#!/usr/bin/env node
/**
 * Cria um coach e o usuário de login correspondente.
 *
 * Substitui o passo manual de inserir SQL à mão e ligar o auth_user_id —
 * que era onde dava errado, porque esquecer esse vínculo faz o painel
 * responder "usuário sem perfil de coach" sem dizer o motivo.
 *
 *   node scripts/create-coach.mjs "Ana Souza" ana@clinica.com "Nutricionista" "CRN-3 12345"
 *
 * Lê SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY do .env.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import process from 'node:process';
import { ROOT, loadEnv, pgConfig } from './_shared.mjs';

const root = ROOT;

// Carrega o .env sem depender de dotenv na raiz do monorepo.
await loadEnv();

const [fullName, email, profession, professionalReg] = process.argv.slice(2);

if (!fullName || !email) {
  console.error(`
Uso:
  node scripts/create-coach.mjs "<nome>" <email> ["<profissão>"] ["<registro>"]

Exemplo:
  node scripts/create-coach.mjs "Ana Souza" ana@clinica.com "Nutricionista" "CRN-3 12345"
`);
  process.exit(1);
}

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('\nSUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY precisam estar no .env.\n');
  process.exit(1);
}

const { createClient } = await import('@supabase/supabase-js');
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Senha temporária forte. O coach troca no primeiro acesso.
const tempPassword = crypto.randomBytes(12).toString('base64url');

console.log(`\nCriando login para ${email}…`);

const { data: created, error: authError } = await db.auth.admin.createUser({
  email,
  password: tempPassword,
  email_confirm: true,
});

let authUserId = created?.user?.id;

if (authError) {
  // Usuário já existe: reaproveita em vez de falhar, para o script poder ser
  // rodado de novo depois de um erro no meio do caminho.
  if (/already/i.test(authError.message)) {
    const { data: list } = await db.auth.admin.listUsers();
    authUserId = list?.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id;
    if (!authUserId) {
      console.error(`\nUsuário ${email} já existe mas não consegui localizá-lo.\n`);
      process.exit(1);
    }
    console.log('  usuário já existia; reaproveitando.');
  } else {
    console.error(`\nFalha ao criar usuário: ${authError.message}\n`);
    process.exit(1);
  }
}

const { data: coach, error: coachError } = await db
  .from('coaches')
  .upsert(
    {
      auth_user_id: authUserId,
      full_name: fullName,
      email,
      profession: profession ?? null,
      professional_reg: professionalReg ?? null,
      onboarded_at: new Date().toISOString(),
    },
    { onConflict: 'email' },
  )
  .select('id, full_name, email, seat_limit')
  .single();

if (coachError) {
  console.error(`\nFalha ao criar o perfil de coach: ${coachError.message}\n`);
  process.exit(1);
}

console.log(`
✅ Coach criado.

   Nome:   ${coach.full_name}
   E-mail: ${coach.email}
   Vagas:  ${coach.seat_limit} alunos
   ID:     ${coach.id}
${authError ? '' : `
   Senha temporária: ${tempPassword}
   ⚠️ Entregue por canal seguro e peça a troca no primeiro acesso.`}

Próximo passo: entrar no painel e gerar um convite em Alunos → Convidar aluno.
`);
