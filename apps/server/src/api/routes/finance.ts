import type { FastifyInstance } from 'fastify';
import { db, unwrap } from '../../lib/db.js';
import { listStudentsOfCoach } from '../../repos/students.js';
import type { AuthenticatedRequest } from '../auth.js';
import { sendError } from './shared.js';

export function registerFinanceRoutes(api: FastifyInstance): void {
  api.get('/finance/summary', async (request: AuthenticatedRequest, reply) => {
    try {
      const coachId = request.coach!.id;
      const students = await listStudentsOfCoach(coachId);
      const studentIds = students.map((student) => student.id);
      const payments = unwrap<{ amount_cents: number; fee_cents: number; status: string; paid_at: string | null }[]>(await db.from('payments').select('amount_cents, fee_cents, status, paid_at').or(studentIds.length ? `coach_id.eq.${coachId},student_id.in.(${studentIds.join(',')})` : `coach_id.eq.${coachId}`).order('paid_at', { ascending: false }));
      const paid = payments.filter((payment) => payment.status === 'paid' && payment.paid_at);
      const now = new Date();
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const inMonth = paid.filter((payment) => new Date(payment.paid_at!) >= monthStart);
      const sum = (rows: typeof paid) => rows.reduce((acc, payment) => acc + payment.amount_cents - payment.fee_cents, 0);
      const activeSubs = unwrap<{ id: string }[]>(await db.from('subscriptions').select('id').in('status', ['active', 'trialing']).or(studentIds.length ? `coach_id.eq.${coachId},student_id.in.(${studentIds.join(',')})` : `coach_id.eq.${coachId}`));
      return {
        currency: 'brl',
        netThisMonthCents: sum(inMonth),
        netAllTimeCents: sum(paid),
        paidInvoices: paid.length,
        failedInvoices: payments.filter((payment) => payment.status === 'failed').length,
        activeSubscriptions: activeSubs.length,
        activeStudents: students.filter((student) => student.status === 'active').length,
        seatLimit: request.coach!.seat_limit,
      };
    } catch (err) {
      return sendError(reply, err);
    }
  });

  api.get('/finance/payments', async (request: AuthenticatedRequest, reply) => {
    try {
      const students = await listStudentsOfCoach(request.coach!.id);
      const ids = students.map((student) => student.id);
      const nameById = new Map(students.map((student) => [student.id, student.full_name]));
      const payments = unwrap<Record<string, unknown>[]>(await db.from('payments').select('*').or(ids.length ? `coach_id.eq.${request.coach!.id},student_id.in.(${ids.join(',')})` : `coach_id.eq.${request.coach!.id}`).order('paid_at', { ascending: false, nullsFirst: false }).limit(200));
      return { payments: payments.map((payment) => ({ ...payment, student_name: nameById.get(payment.student_id as string) ?? null })) };
    } catch (err) {
      return sendError(reply, err);
    }
  });

  api.get('/finance/ledger', async (request: AuthenticatedRequest, reply) => {
    try {
      return { entries: unwrap<Record<string, unknown>[]>(await db.from('billing_ledger_entries').select('id, entry_type, amount_cents, currency, stripe_object_id, created_at, order_id').eq('coach_id', request.coach!.id).order('created_at', { ascending: false }).limit(300)) };
    } catch (err) { return sendError(reply, err); }
  });

  api.get('/finance/ai-costs', async (request: AuthenticatedRequest, reply) => {
    try {
      const coachId = request.coach!.id;
      const students = await listStudentsOfCoach(coachId);
      const ids = students.map((student) => student.id);
      const nameById = new Map(students.map((student) => [student.id, student.full_name]));
      const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
      const rows = unwrap<Array<{ student_id: string | null; purpose: string | null; cost_usd_micros: number | null; created_at: string }>>(
        await db
          .from('ai_generations')
          .select('student_id, purpose, cost_usd_micros, created_at')
          .or(ids.length ? `coach_id.eq.${coachId},student_id.in.(${ids.join(',')})` : `coach_id.eq.${coachId}`)
          .gte('created_at', since),
      );

      const monthly = new Map<string, { usdMicros: number; generations: number }>();
      const byStudent = new Map<string, { usdMicros: number; generations: number }>();
      const byPurpose = new Map<string, { usdMicros: number; generations: number }>();
      const bump = (bucket: Map<string, { usdMicros: number; generations: number }>, key: string, cost: number) => {
        const current = bucket.get(key) ?? { usdMicros: 0, generations: 0 };
        current.usdMicros += cost;
        current.generations += 1;
        bucket.set(key, current);
      };
      for (const row of rows) {
        const cost = row.cost_usd_micros ?? 0;
        bump(monthly, row.created_at.slice(0, 7), cost);
        if (row.student_id) bump(byStudent, row.student_id, cost);
        bump(byPurpose, row.purpose || 'outro', cost);
      }
      const list = (bucket: Map<string, { usdMicros: number; generations: number }>) =>
        [...bucket.entries()].map(([key, value]) => ({ key, ...value })).sort((a, b) => (a.key > b.key ? -1 : 1));

      return {
        currency: 'usd',
        sinceDays: 90,
        totalUsdMicros: rows.reduce((sum, row) => sum + (row.cost_usd_micros ?? 0), 0),
        byMonth: list(monthly),
        byStudent: byStudent.size
          ? [...byStudent.entries()].map(([id, value]) => ({ student_id: id, student_name: nameById.get(id) ?? null, ...value })).sort((a, b) => b.usdMicros - a.usdMicros)
          : [],
        byPurpose: list(byPurpose),
      };
    } catch (err) { return sendError(reply, err); }
  });
}
