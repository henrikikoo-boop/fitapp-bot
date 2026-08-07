import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { db, unwrapMaybe } from '../../lib/db.js';

/**
 * Autenticação da Admin API — deliberadamente separada da autenticação do
 * painel de coach/aluno (api/auth.ts). Token opaco em vez de sessão Supabase:
 * é o caminho mais simples e seguro para uma API interna sem tela de login
 * ainda (cadia-execution-plan.md, Sprint 9). O token nunca é armazenado em
 * claro — só o hash (scripts/create-admin.mjs gera e mostra uma vez).
 */

export type AdminRole = 'operations' | 'super_admin';

export interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  role: AdminRole;
}

export interface AdminRequest extends FastifyRequest {
  admin?: AdminUser;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function requireAdmin(request: AdminRequest, reply: FastifyReply): Promise<void> {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    reply.code(401).send({ error: 'não autenticado', code: 'unauthorized', requestId: request.id });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    reply.code(401).send({ error: 'não autenticado', code: 'unauthorized', requestId: request.id });
    return;
  }

  const admin = unwrapMaybe<AdminUser>(
    await db
      .from('admin_users')
      .select('id, email, full_name, role')
      .eq('token_hash', hashToken(token))
      .eq('active', true)
      .maybeSingle(),
  );

  if (!admin) {
    reply.code(401).send({ error: 'token inválido', code: 'unauthorized', requestId: request.id });
    return;
  }

  request.admin = admin;
  // Fire-and-forget: não pode atrasar a resposta nem derrubar a requisição
  // por causa de um update de telemetria.
  void db.from('admin_users').update({ last_used_at: new Date().toISOString() }).eq('id', admin.id);
}

/** Ações críticas (mutação) exigem super_admin — operations é só leitura por padrão. */
export function requireSuperAdmin(request: AdminRequest, reply: FastifyReply): boolean {
  if (request.admin?.role !== 'super_admin') {
    reply.code(403).send({ error: 'requer super_admin', code: 'forbidden', requestId: request.id });
    return false;
  }
  return true;
}
