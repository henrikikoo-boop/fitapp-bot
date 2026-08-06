import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, unwrap } from '../../lib/db.js';
import { listStudentsOfCoach } from '../../repos/students.js';
import type { AuthenticatedRequest } from '../auth.js';
import { sendError } from './shared.js';

export function registerReportRoutes(api: FastifyInstance): void {
  api.get('/reports/advanced', async (request: AuthenticatedRequest, reply) => {
    try {
      const query = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }).parse(request.query);
      const students = await listStudentsOfCoach(request.coach!.id);
      const ids = students.map((student) => student.id);
      const from = query.from?.toISOString() ?? new Date(Date.now() - 30 * 86400000).toISOString();
      const to = query.to?.toISOString() ?? new Date().toISOString();
      const [checkins, measurements] = await Promise.all([
        ids.length ? unwrap<Record<string, unknown>[]>(await db.from('checkins').select('student_id, diet_adherence_pct, workout_completed, weight_kg').in('student_id', ids).gte('reference_date', from.slice(0, 10)).lte('reference_date', to.slice(0, 10))) : [],
        ids.length ? unwrap<Record<string, unknown>[]>(await db.from('measurements').select('student_id, measured_at, weight_kg').in('student_id', ids).gte('measured_at', from).lte('measured_at', to).order('measured_at')) : [],
      ]);
      const report = students.map((student) => {
        const studentCheckins = checkins.filter((row) => row.student_id === student.id);
        const weights = measurements.filter((row) => row.student_id === student.id && row.weight_kg !== null).map((row) => Number(row.weight_kg));
        const adherence = studentCheckins.map((row) => Number(row.diet_adherence_pct)).filter(Number.isFinite);
        const firstWeight = weights[0];
        const lastWeight = weights[weights.length - 1];
        return {
          studentId: student.id,
          studentName: student.full_name,
          checkinCount: studentCheckins.length,
          workoutCount: studentCheckins.filter((row) => row.workout_completed === true).length,
          adherenceRatePct: adherence.length ? Math.round(adherence.reduce((sum, value) => sum + value, 0) / adherence.length) : null,
          weightChangeKg: firstWeight !== undefined && lastWeight !== undefined && weights.length > 1 ? Number((lastWeight - firstWeight).toFixed(2)) : null,
        };
      });
      return { period: { from, to }, generatedAt: new Date().toISOString(), students: report };
    } catch (err) {
      if (err instanceof z.ZodError) return reply.code(400).send({ error: 'filtro inválido', issues: err.issues });
      return sendError(reply, err);
    }
  });
}
