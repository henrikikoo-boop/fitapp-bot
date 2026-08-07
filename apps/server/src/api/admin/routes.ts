import type { FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';
import { getDrizzleConnection } from '../../db/drizzle/client.js';
import { createMessageQueueInfrastructure } from '../../jobs/queue.js';
import { requireAdmin, type AdminRequest } from './auth.js';

let messageQueues: ReturnType<typeof createMessageQueueInfrastructure> | null = null;
function getQueues() {
  return messageQueues ??= createMessageQueueInfrastructure();
}

function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const [user, domain] = email.split('@');
  if (!domain) return '***';
  return `${(user ?? '').slice(0, 2)}***@${domain}`;
}

/**
 * Plugin Fastify da Admin API — `/internal/admin`. O painel (quando existir)
 * nunca fala direto com o Supabase; fala só com estes endpoints
 * (cadia-execution-plan.md, Sprint 9). Nenhum endpoint genérico tipo
 * `run-sql`: cada rota tem finalidade e autorização específicas.
 */
export async function registerAdminRoutes(app: FastifyInstance): Promise<void> {
  await app.register(async (api) => {
    api.addHook('preHandler', requireAdmin);

    api.get('/overview', async (_request: AdminRequest, reply) => {
      const { db } = getDrizzleConnection();
      const [students, activeToday, messagesToday, adherenceToday] = await Promise.all([
        db.execute(sql`select count(*)::int as n from students`),
        db.execute(sql`select count(*)::int as n from students where last_seen_at >= now() - interval '1 day'`),
        db.execute(sql`select count(*)::int as n from messages where created_at >= now() - interval '1 day'`),
        db.execute(sql`select count(*)::int as n from adherence_events where reference_date = current_date`),
      ]);
      const queueDepth = await getQueues().queueDepth();

      return {
        students: { total: (students.rows[0] as { n: number }).n, activeLast24h: (activeToday.rows[0] as { n: number }).n },
        operation: {
          messagesLast24h: (messagesToday.rows[0] as { n: number }).n,
          adherenceEventsToday: (adherenceToday.rows[0] as { n: number }).n,
        },
        queues: queueDepth,
      };
    });

    api.get('/queues', async (_request: AdminRequest, reply) => {
      return { queues: await getQueues().queueDepth() };
    });

    // Cadia Operations interna 3 (cadia-execution-plan.md, Fase 7): custo e
    // volume de IA por funcionalidade — a pergunta "onde o custo de IA está
    // indo" sem precisar de acesso direto ao banco.
    api.get('/ai-usage', async (request: AdminRequest, reply) => {
      const days = Math.min(90, Math.max(1, Number((request.query as { days?: string }).days) || 30));
      const { db } = getDrizzleConnection();
      const result = await db.execute(sql`
        select
          purpose,
          count(*)::int as requests,
          coalesce(sum(cost_usd_micros), 0)::bigint as cost_usd_micros,
          coalesce(avg(latency_ms), 0)::int as avg_latency_ms,
          coalesce(sum((guardrail_flags != '{}')::int), 0)::int as guardrail_hits,
          coalesce(sum(coalesce(image_count, 0)), 0)::int as images,
          coalesce(sum(coalesce(audio_seconds, 0)), 0)::int as audio_seconds
        from ai_generations
        where created_at >= now() - make_interval(days => ${days})
        group by purpose
        order by cost_usd_micros desc
      `);
      const rows = result.rows as Array<{
        purpose: string; requests: number; cost_usd_micros: string; avg_latency_ms: number;
        guardrail_hits: number; images: number; audio_seconds: number;
      }>;
      const byPurpose = rows.map((row) => ({
        purpose: row.purpose,
        requests: row.requests,
        costUsd: Number(row.cost_usd_micros) / 1_000_000,
        avgLatencyMs: row.avg_latency_ms,
        guardrailHits: row.guardrail_hits,
        images: row.images,
        audioSeconds: row.audio_seconds,
      }));
      return {
        rangeDays: days,
        byPurpose,
        totalCostUsd: byPurpose.reduce((sum, row) => sum + row.costUsd, 0),
        totalRequests: byPurpose.reduce((sum, row) => sum + row.requests, 0),
      };
    });

    // Busca administrativa (cadia-refactor.md — "Cadia Operations", §2): por
    // nome, e-mail ou identificador do canal. E-mail sempre mascarado — a
    // busca funciona sem precisar exibir o dado em claro.
    api.get('/users', async (request: AdminRequest, reply) => {
      const query = String((request.query as { q?: string }).q ?? '').trim();
      if (query.length < 2) return { users: [] };
      const { db } = getDrizzleConnection();
      const like = `%${query}%`;
      const result = await db.execute(sql`
        select distinct s.id, s.full_name, s.email, s.status, s.profile, s.created_at
        from students s
        left join student_channels sc on sc.student_id = s.id
        where s.full_name ilike ${like} or s.email ilike ${like} or sc.external_id ilike ${like}
        order by s.created_at desc
        limit 20
      `);
      const rows = result.rows as Array<{
        id: string; full_name: string | null; email: string | null; status: string; profile: string; created_at: string;
      }>;
      return {
        users: rows.map((row) => ({
          id: row.id, fullName: row.full_name, email: maskEmail(row.email),
          status: row.status, profile: row.profile, createdAt: row.created_at,
        })),
      };
    });

    api.get('/users/:id', async (request: AdminRequest, reply) => {
      const { id } = request.params as { id: string };
      const { db } = getDrizzleConnection();

      const studentRows = await db.execute(sql`
        select id, profile, status, full_name, email, timezone, locale, created_at, last_seen_at
        from students where id = ${id} limit 1
      `);
      const student = studentRows.rows[0] as Record<string, unknown> | undefined;
      if (!student) {
        return reply.code(404).send({ error: 'aluno não encontrado', code: 'not_found', requestId: request.id });
      }

      const [checkinsCount, activePlans, latestAnamnesis, recentEvents] = await Promise.all([
        db.execute(sql`select count(*)::int as n from checkins where student_id = ${id}`),
        db.execute(sql`select kind, status, source, created_at from plans where student_id = ${id} and status = 'active'`),
        db.execute(sql`select completed_at, goal from anamneses where student_id = ${id} order by version desc limit 1`),
        db.execute(sql`select event_type, occurred_at from domain_events where student_id = ${id} order by occurred_at desc limit 10`),
      ]);

      return {
        student: {
          id: student.id,
          profile: student.profile,
          status: student.status,
          fullName: student.full_name,
          email: maskEmail(student.email as string | null),
          timezone: student.timezone,
          locale: student.locale,
          createdAt: student.created_at,
          lastSeenAt: student.last_seen_at,
        },
        journey: {
          checkinsCount: (checkinsCount.rows[0] as { n: number }).n,
          activePlans: activePlans.rows,
          onboardingCompleted: Boolean((latestAnamnesis.rows[0] as { completed_at: string | null } | undefined)?.completed_at),
          goal: (latestAnamnesis.rows[0] as { goal: string | null } | undefined)?.goal ?? null,
        },
        recentEvents: recentEvents.rows,
      };
    });
  }, { prefix: '/internal/admin' });
}
