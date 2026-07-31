import { createClient } from '@supabase/supabase-js';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { db, unwrapMaybe, type Coach } from '../lib/db.js';

/**
 * Autenticação do painel.
 *
 * O front manda o access token do Supabase no header Authorization. Validamos
 * chamando o próprio Supabase — assim revogação de sessão vale na hora, o que
 * não aconteceria se apenas verificássemos a assinatura do JWT localmente.
 */

const authClient = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export interface AuthenticatedRequest extends FastifyRequest {
  coach?: Coach;
}

export async function requireCoach(
  request: AuthenticatedRequest,
  reply: FastifyReply,
): Promise<void> {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return reply.code(401).send({ error: 'não autenticado' });
  }

  const token = header.slice('Bearer '.length);
  const { data, error } = await authClient.auth.getUser(token);

  if (error || !data.user) {
    return reply.code(401).send({ error: 'sessão inválida' });
  }

  const coach = unwrapMaybe<Coach>(
    await db.from('coaches').select('*').eq('auth_user_id', data.user.id).maybeSingle(),
  );

  if (!coach) {
    return reply.code(403).send({ error: 'usuário sem perfil de coach' });
  }

  request.coach = coach;
}

/**
 * Confirma que o aluno pertence ao coach logado.
 *
 * Toda rota que recebe :studentId passa por aqui. As políticas de RLS já
 * protegem o acesso direto ao banco, mas a API usa a service key — então a
 * checagem tem que ser explícita aqui, e não é opcional.
 */
export async function assertOwnsStudent(coachId: string, studentId: string): Promise<boolean> {
  const row = unwrapMaybe<{ id: string }>(
    await db
      .from('students')
      .select('id')
      .eq('id', studentId)
      .eq('coach_id', coachId)
      .maybeSingle(),
  );
  return row !== null;
}
