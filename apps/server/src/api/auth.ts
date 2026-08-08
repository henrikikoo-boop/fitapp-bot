import { createClient } from '@supabase/supabase-js';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';

/**
 * Autenticação do painel.
 *
 * O front manda o access token do Supabase no header Authorization. Validamos
 * chamando o próprio Supabase — assim revogação de sessão vale na hora, o que
 * não aconteceria se apenas verificássemos a assinatura do JWT localmente.
 *
 * O modelo "aluno × professor" foi descontinuado (07/08/2026): não existem
 * mais perfis de coach nem vínculo aluno↔coach no produto — só a validação
 * de sessão genérica abaixo.
 */

const authClient = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export interface AuthenticatedRequest extends FastifyRequest {
  userId?: string;
}

/** Valida o Bearer token contra o Supabase e devolve o userId autenticado. */
export async function authenticate(
  request: AuthenticatedRequest,
  reply: FastifyReply,
): Promise<string | null> {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    reply.code(401).send({ error: 'não autenticado', code: 'unauthorized', requestId: request.id });
    return null;
  }
  const token = header.slice('Bearer '.length);
  const { data, error } = await authClient.auth.getUser(token);
  if (error || !data.user) {
    reply.code(401).send({ error: 'sessão inválida', code: 'unauthorized', requestId: request.id });
    return null;
  }
  request.userId = data.user.id;
  return data.user.id;
}

/** Authenticates a Supabase user without requiring a coach/student profile. */
export async function requireAuthenticated(
  request: AuthenticatedRequest,
  reply: FastifyReply,
): Promise<void> {
  await authenticate(request, reply);
}