import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, unwrap, type Student } from '../../lib/db.js';
import { ForbiddenError } from '../../lib/errors.js';
import { calculateBodyComposition } from '../../domain/body-composition.js';
import { computeProgress, listCheckins, listMeasurements, listSkinfoldAssessments } from '../../repos/tracking.js';
import { listPlans } from '../../repos/plans.js';
import { getLatestAnamnesis, listStudentsOfCoach } from '../../repos/students.js';
import { assertOwnsStudent, type AuthenticatedRequest } from '../auth.js';
import { sendError } from './shared.js';

export function registerStudentRoutes(api: FastifyInstance): void {
  api.get('/students', async (request: AuthenticatedRequest, reply) => {
    try {
      const students = await listStudentsOfCoach(request.coach!.id);
      const ids = students.map((s) => s.id);
      const lastCheckins = ids.length
        ? unwrap<{ student_id: string; reference_date: string }[]>(
            await db.from('checkins').select('student_id, reference_date').in('student_id', ids).order('reference_date', { ascending: false }),
          )
        : [];

      const lastByStudent = new Map<string, string>();
      for (const checkin of lastCheckins) {
        if (!lastByStudent.has(checkin.student_id)) lastByStudent.set(checkin.student_id, checkin.reference_date);
      }
      return { students: students.map((student) => ({ ...student, last_checkin_at: lastByStudent.get(student.id) ?? null })) };
    } catch (err) {
      return sendError(reply, err);
    }
  });

  api.get('/students/:studentId', async (request: AuthenticatedRequest, reply) => {
    const { studentId } = request.params as { studentId: string };
    try {
      if (!(await assertOwnsStudent(request.coach!.id, studentId))) throw new ForbiddenError('Aluno não encontrado.');

      const [student, anamnesis, plans, checkins, measurements, skinfolds] = await Promise.all([
        db.from('students').select('*').eq('id', studentId).single().then(unwrap<Student>),
        getLatestAnamnesis(studentId),
        listPlans(studentId),
        listCheckins(studentId, 90),
        listMeasurements(studentId, 200),
        listSkinfoldAssessments(studentId, 50),
      ]);

      const latestSkinfold = skinfolds[0] ?? null;
      const compositionMeasurement = latestSkinfold
        ? (latestSkinfold.measurement_id
          ? measurements.find((measurement) => measurement.id === latestSkinfold.measurement_id)
          : measurements.find((measurement) => measurement.measured_at.slice(0, 10) === latestSkinfold.measured_at.slice(0, 10)))
        : null;
      const bodyComposition = latestSkinfold?.estimated_body_fat_pct !== null && latestSkinfold?.estimated_body_fat_pct !== undefined && compositionMeasurement?.weight_kg !== null && compositionMeasurement?.weight_kg !== undefined
        ? {
            ...calculateBodyComposition({ weightKg: Number(compositionMeasurement.weight_kg), bodyFatPct: Number(latestSkinfold.estimated_body_fat_pct) }),
            measuredAt: latestSkinfold.measured_at,
            weightMeasuredAt: compositionMeasurement.measured_at,
            sum7Mm: latestSkinfold.sum7_mm,
            formulaVersion: latestSkinfold.formula_version,
          }
        : null;

      return {
        student,
        anamnesis,
        plans,
        checkins,
        measurements,
        skinfolds,
        bodyComposition,
        progress: computeProgress(checkins, measurements, 30),
      };
    } catch (err) {
      return sendError(reply, err);
    }
  });

  api.get('/plan-templates', async (request: AuthenticatedRequest, reply) => {
    try {
      const query = z.object({ kind: z.enum(['diet', 'workout']).optional() }).parse(request.query);
      let builder = db.from('plan_templates')
        .select('id, code, kind, title, content, target_kcal, target_protein_g, target_carbs_g, target_fat_g')
        .eq('active', true).order('title');
      if (query.kind) builder = builder.eq('kind', query.kind);
      return { templates: unwrap<Record<string, unknown>[]>(await builder) };
    } catch (err) {
      if (err instanceof z.ZodError) return reply.code(400).send({ error: 'tipo de template inválido', issues: err.issues });
      return sendError(reply, err);
    }
  });
}
