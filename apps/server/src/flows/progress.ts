import { features } from '../config.js';
import { AI_DISCLAIMER_SHORT } from '../domain/guardrails.js';
import { formatProgress } from '../domain/format.js';
import {
  computeWeightSummary, deriveMainProgress, summarizeAdherence, buildNextCycleSummary,
  GOAL_LABELS, STRATEGY_SOURCE_LABELS, type MeasurementChange, type ReportData, type ReportIndicators,
} from '../domain/report-data.js';
import {
  ageFromBirthDate, basalMetabolicRate, bodyMassIndex, bmiBand,
  totalDailyEnergyExpenditure, waistHipRatio, waistHipRiskBand,
} from '../domain/nutrition.js';
import { buildReportHtml } from '../domain/report-html.js';
import { renderHtmlToPdf } from '../lib/pdf-from-html.js';
import { barrierLabel } from '../domain/barriers.js';
import { weekStartFor } from '../domain/weekly-adherence.js';
import { DomainError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { db, unwrapMaybe, type ActivityLevel, type Measurement } from '../lib/db.js';
import type { OutboundMessage } from '../messaging/types.js';
import { getLatestAnamnesis, type StudentContext } from '../repos/students.js';
import {
  computeHabitStreaks, computeProgress, listCheckins, listMeasurements, listSkinfoldAssessments,
  todayInTimezone,
} from '../repos/tracking.js';
import { listAdherenceEvents } from '../repos/adherence.js';
import { listWeeklyMetrics } from '../repos/weekly-metrics.js';
import { getActivePlan } from '../repos/plans.js';
import { summarizeMealSlotAdherence } from '../repos/meal-logs.js';
import { generateProgressSummary } from '../ai/generate.js';
import { sendProcessingStatus } from './processing-status.js';

export async function showProgress(ctx: StudentContext): Promise<OutboundMessage[]> {
  const periodDays = 30;
  const [checkins, measurements, skinfolds] = await Promise.all([
    listCheckins(ctx.student.id, periodDays),
    listMeasurements(ctx.student.id, 100),
    listSkinfoldAssessments(ctx.student.id, 20),
  ]);

  const stats = computeProgress(checkins, measurements, periodDays);
  if (stats.checkinCount === 0 && measurements.length === 0 && skinfolds.length === 0) {
    return [
      {
        text: 'Ainda não tenho dados seus. Manda /checkin ou /peso para começarmos a série.',
        parseMode: 'plain',
      },
    ];
  }

  const messages: OutboundMessage[] = [
    {
      text: formatProgress(stats, periodDays, {
        latestMeasurement: measurements[0] ?? null,
        previousMeasurement: measurements[1] ?? null,
        latestSkinfold: skinfolds[0] ?? null,
      }),
      parseMode: 'markdown',
    },
  ];

  if (features.ai && stats.checkinCount >= 3) {
    messages.push({
      text: 'Quer que eu escreva uma leitura do seu progresso?',
      parseMode: 'plain',
      buttons: [{ label: '✨ Gerar leitura', data: 'menu:summary' }],
    });
  }

  return messages;
}

export async function showReport(ctx: StudentContext): Promise<OutboundMessage[]> {
  const periodDays = 30;
  const student = ctx.student;
  const sinceDate = todayInTimezone(student.timezone, new Date(Date.now() - periodDays * 86_400_000));

  const toDate = todayInTimezone(student.timezone);
  const [checkins, measurements, skinfolds, anamnesis, activePlan, adherenceEvents, weeklyMetrics, mealSlots] = await Promise.all([
    listCheckins(student.id, periodDays),
    listMeasurements(student.id, 30),
    listSkinfoldAssessments(student.id, 30),
    getLatestAnamnesis(student.id),
    getActivePlan(student.id, 'diet'),
    listAdherenceEvents(student.id, sinceDate),
    listWeeklyMetrics(student.id, weekStartFor(sinceDate)),
    summarizeMealSlotAdherence({ studentId: student.id, fromDate: sinceDate, toDate }),
  ]);

  const stats = computeProgress(checkins, measurements, periodDays);
  if (stats.checkinCount === 0 && measurements.length === 0 && skinfolds.length === 0) {
    return [{ text: 'Ainda não tenho dados seus para gerar um relatório. Manda /checkin ou /peso.', parseMode: 'plain' }];
  }

  const weightSeries = buildWeightSeries(checkins, measurements);
  const bodyComposition = buildBodyComposition(skinfolds, weightSeries);
  const bodyFat = await latestBodyFat(student.id, skinfolds);
  const measurementsPaired = measurementPairs(measurements[0] ?? null);
  const notes = checkins.map((c) => c.notes).filter((n): n is string => Boolean(n));
  const weightSummary = { ...computeWeightSummary(weightSeries), weeklyRateKg: weeklyRate(weightSeries) };
  // RCQ precisa da medição mais recente que TENHA cintura+quadril — não a
  // mais recente de qualquer tipo. /peso grava em `measurements` só com
  // peso (Etapa 11), então `measurements[0]` frequentemente não tem os dois.
  const measurementWithWaistHip = measurements.find((m) => m.waist_cm !== null && m.hip_cm !== null) ?? null;
  const indicators = computeReportIndicators({
    student,
    activityLevel: anamnesis?.activity_level,
    currentWeightKg: weightSummary.currentKg,
    latestMeasurement: measurementWithWaistHip
      ? { waist_cm: measurementWithWaistHip.waist_cm, hip_cm: measurementWithWaistHip.hip_cm }
      : null,
  });

  const adherence = summarizeAdherence(adherenceEvents, weeklyMetrics);
  const mainProgress = deriveMainProgress({
    weightChangeKg: weightSummary.changeKg,
    goal: anamnesis?.goal ?? null,
    checkinStreak: stats.currentStreakDays,
    adherencePct: stats.avgDietAdherencePct,
  });
  const nextCycle = buildNextCycleSummary({
    mostConsistentArea: adherence.mostConsistentArea,
    topBarrier: adherence.topBarrier,
    currentCommitment: student.first_commitment,
    reviewDate: student.first_weekly_summary_at ? formatFullDate(student.first_weekly_summary_at) : null,
  });

  const reportData: ReportData = {
    studentName: student.full_name,
    generatedAt: new Date(),
    rangeLabel: `últimos ${periodDays} dias`,
    rangeDays: periodDays,
    page1: {
      goal: anamnesis?.goal ? GOAL_LABELS[anamnesis.goal] : null,
      strategyTitle: activePlan?.title ?? null,
      strategySource: activePlan ? (STRATEGY_SOURCE_LABELS[activePlan.source] ?? null) : null,
      initialWeightKg: weightSummary.initialKg,
      currentWeightKg: weightSummary.currentKg,
      weightChangeKg: weightSummary.changeKg,
      adherencePct: stats.avgDietAdherencePct,
      daysRegistered: stats.checkinCount,
      mainProgress,
      mainBarrier: adherence.topBarrier ? barrierLabel(adherence.topBarrier) : null,
      indicators,
    },
    page2: {
      points: bodyComposition,
      summary: weightSummary,
      dataQuality: buildDataQuality(weightSeries, periodDays, bodyFat.pct, stats.checkinCount),
      bodyFatPct: bodyFat.pct,
      bodyFatSource: bodyFat.source,
    },
    page3: { current: measurementsPaired, changes: measurementChangeSummary(measurements) },
    page4: {
      ...adherence,
      weeks: weeklyMetrics.map((week) => ({
        weekLabel: formatShortDate(week.weekStart), adherencePct: week.adherencePct,
        daysRegistered: week.daysRegistered, recoveredAfterGap: week.recoveredAfterGap,
      })),
      mealSlots: mealSlots.map((s) => ({
        mealName: s.mealName,
        asPlannedPct: s.asPlannedPct,
        loggedDays: s.loggedDays,
      })),
    },
    page5: nextCycle,
    notes,
  };

  try {
    const html = buildReportHtml(reportData);
    const content = await renderHtmlToPdf(html);
    return [
      {
        text: '📄 Relatório de progresso gerado.',
        parseMode: 'plain',
        document: {
          filename: `progresso-${student.id.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.pdf`,
          content,
          mimeType: 'application/pdf',
        },
      },
    ];
  } catch (err) {
    logger.error({ studentId: student.id, err }, 'falha ao gerar PDF do relatório');
    return [{ text: 'Não consegui montar o PDF agora. Tenta de novo mais tarde.', parseMode: 'plain' }];
  }
}

function formatFullDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

export async function showHabits(ctx: StudentContext): Promise<OutboundMessage[]> {
  const checkins = await listCheckins(ctx.student.id, 30);
  if (checkins.length === 0) {
    return [{ text: 'Ainda não registrei hábitos seus. Manda /checkin para começarmos.', parseMode: 'plain' }];
  }

  const streaks = computeHabitStreaks(checkins, new Date());
  const waterIcon = streaks.waterStreakDays > 0 ? '💧' : '🫙';
  const workoutIcon = streaks.workoutStreakDays > 0 ? '🏋️' : '💤';
  const checkinIcon = streaks.checkinStreakDays > 0 ? '📅' : '📭';

  const lines = [
    '*Seus hábitos (30 dias)*',
    `${checkinIcon} Check-ins seguidos: *${streaks.checkinStreakDays}* dia(s)`,
    `${workoutIcon} Treinos seguidos: *${streaks.workoutStreakDays}* dia(s)`,
    `${waterIcon} Água (≥2 L) seguidos: *${streaks.waterStreakDays}* dia(s)`,
    '',
    `Nos últimos 30 dias: ${streaks.workoutsInPeriod} treinos e ${streaks.waterDaysInPeriod} dias com água em dia.`,
    '',
    'Marque sua água e seu treino no /checkin para não quebrar a sequência.',
  ];

  return [{ text: lines.join('\n'), parseMode: 'markdown' }];
}

function buildWeightSeries(
  checkins: { reference_date: string; weight_kg: number | null }[],
  measurements: { measured_at: string; weight_kg: number | null }[],
): { date: string; label: string; weightKg: number }[] {
  const merged: Record<string, number> = {};
  for (const c of checkins) {
    if (c.weight_kg !== null) merged[c.reference_date] = Number(c.weight_kg);
  }
  for (const m of measurements) {
    if (m.weight_kg !== null) merged[m.measured_at.slice(0, 10)] = Number(m.weight_kg);
  }
  return Object.entries(merged)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, weightKg]) => ({ date, label: formatShortDate(date), weightKg }));
}

/**
 * Um ponto por registro de peso (Etapa 3, PLANO_MELHORIAS_UX_TRACKING.md) —
 * antes só entrava aqui quem tinha dobra cutânea próxima, deixando a página
 * de composição vazia pra quem só registra peso. Agora todo peso vira uma
 * barra; quando há dobra em até 3 dias de distância, a barra ganha a pilha
 * de composição, senão fica sólida (só o peso).
 */
function buildBodyComposition(
  skinfolds: { estimated_body_fat_pct: number | null; measured_at: string }[],
  weightSeries: { date: string; label: string; weightKg: number }[],
): { label: string; weightKg: number; fatMassKg: number | null; leanMassKg: number | null }[] {
  const MAX_DISTANCE_DAYS = 3;
  const validSkinfolds = skinfolds.filter((s) => s.estimated_body_fat_pct !== null);

  return weightSeries.map((point) => {
    let bestPct: number | null = null;
    let bestDist = Infinity;
    for (const s of validSkinfolds) {
      const sDate = s.measured_at.slice(0, 10);
      const dist = Math.abs(Math.round((Date.parse(point.date) - Date.parse(sDate)) / 86_400_000));
      if (dist <= MAX_DISTANCE_DAYS && dist < bestDist) {
        bestDist = dist;
        bestPct = Number(s.estimated_body_fat_pct);
      }
    }
    if (bestPct === null) {
      return { label: point.label, weightKg: point.weightKg, fatMassKg: null, leanMassKg: null };
    }
    const fatMassKg = round1(point.weightKg * (bestPct / 100));
    return { label: point.label, weightKg: point.weightKg, fatMassKg, leanMassKg: round1(point.weightKg - fatMassKg) };
  });
}

/**
 * Indicadores calculados (Etapa 10, PLANO_MELHORIAS_UX_TRACKING.md) — nunca
 * pedidos à IA, sempre fórmula determinística a partir do que já está
 * registrado. Cada indicador degrada pra null independentemente quando falta
 * o dado que ele precisa, em vez de tudo-ou-nada.
 */
function computeReportIndicators(input: {
  student: StudentContext['student'];
  activityLevel: ActivityLevel | null | undefined;
  currentWeightKg: number | null;
  latestMeasurement: { waist_cm: number | null; hip_cm: number | null } | null;
}): ReportIndicators {
  const { student, activityLevel, currentWeightKg, latestMeasurement } = input;
  const heightCm = student.height_cm;
  const age = student.birth_date ? ageFromBirthDate(student.birth_date) : null;

  const bmi = currentWeightKg !== null && heightCm ? bodyMassIndex(currentWeightKg, heightCm) : null;

  let bmrKcal: number | null = null;
  let tdeeKcal: number | null = null;
  if (currentWeightKg !== null && heightCm && age !== null && student.sex && activityLevel) {
    const energyInput = { weightKg: currentWeightKg, heightCm, ageYears: age, sex: student.sex, activityLevel };
    bmrKcal = basalMetabolicRate(energyInput);
    tdeeKcal = totalDailyEnergyExpenditure(energyInput);
  }

  let whr: number | null = null;
  let whrBand: string | null = null;
  if (latestMeasurement?.waist_cm && latestMeasurement.hip_cm) {
    whr = waistHipRatio(latestMeasurement.waist_cm, latestMeasurement.hip_cm);
    whrBand = waistHipRiskBand(whr, student.sex);
  }

  return { bmi, bmiBand: bmi !== null ? bmiBand(bmi) : null, bmrKcal, tdeeKcal, whr, whrBand };
}

async function latestBodyFat(
  studentId: string,
  skinfolds: { estimated_body_fat_pct: number | null; measured_at: string }[],
): Promise<{ pct: number | null; source: string | null }> {
  const photo = unwrapMaybe<{ estimated_body_fat_pct: number | null; created_at: string }>(
    await db
      .from('body_assessments')
      .select('estimated_body_fat_pct, created_at')
      .eq('student_id', studentId)
      .not('estimated_body_fat_pct', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  const skinfold = skinfolds.find((s) => s.estimated_body_fat_pct !== null);

  const candidates: { at: string; pct: number; source: string }[] = [];
  if (photo?.estimated_body_fat_pct !== null && photo?.estimated_body_fat_pct !== undefined) {
    candidates.push({ at: photo.created_at, pct: Number(photo.estimated_body_fat_pct), source: 'avaliação por foto' });
  }
  if (skinfold?.estimated_body_fat_pct !== null && skinfold?.estimated_body_fat_pct !== undefined) {
    candidates.push({ at: skinfold.measured_at, pct: Number(skinfold.estimated_body_fat_pct), source: 'avaliação de dobras' });
  }
  if (candidates.length === 0) return { pct: null, source: null };
  candidates.sort((a, b) => (a.at > b.at ? -1 : 1));
  return { pct: candidates[0]!.pct, source: candidates[0]!.source };
}

// Etapa 10 (PLANO_MELHORIAS_UX_TRACKING.md): esta lista tinha ficado
// dessincronizada de MEASURE_SEQUENCE (flows/tracking.ts) — braço contraído e
// antebraço são coletados no /medidas há tempo mas nunca apareciam aqui.
const MEASUREMENT_LABELS: Record<string, string> = {
  weight_kg: 'Peso',
  waist_cm: 'Cintura',
  hip_cm: 'Quadril',
  chest_cm: 'Tórax',
  arm_left_relaxed_cm: 'Braço E. relaxado',
  arm_right_relaxed_cm: 'Braço D. relaxado',
  arm_left_contracted_cm: 'Braço E. contraído',
  arm_right_contracted_cm: 'Braço D. contraído',
  forearm_left_cm: 'Antebraço E.',
  forearm_right_cm: 'Antebraço D.',
  thigh_left_cm: 'Coxa E.',
  thigh_right_cm: 'Coxa D.',
  calf_left_cm: 'Panturrilha E.',
  calf_right_cm: 'Panturrilha D.',
  neck_cm: 'Pescoço',
};

/**
 * Colunas NUMERIC do Postgres voltam como string via node-pg/drizzle (evita
 * perda de precisão de float), não como number — `typeof raw === 'number'`
 * nunca é verdadeiro pra elas. Essa era a causa real de "sem histórico
 * suficiente para comparar medidas" aparecer mesmo com dado de sobra: as
 * funções abaixo silenciosamente descartavam toda medida real (Etapa 10,
 * achado ao verificar visualmente o relatório novo, não só lendo o código).
 */
function toFiniteNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

function measurementPairs(row: Measurement | null): { label: string; value: string }[] {
  if (!row) return [];
  const out: { label: string; value: string }[] = [];
  for (const [col, label] of Object.entries(MEASUREMENT_LABELS)) {
    const value = toFiniteNumber((row as unknown as Record<string, unknown>)[col]);
    if (value !== null) out.push({ label, value: col === 'weight_kg' ? `${value} kg` : `${value} cm` });
  }
  return out;
}

/** Compara a medição mais antiga com a mais recente de cada medida (cm). */
function measurementChangeSummary(rows: Measurement[]): MeasurementChange[] {
  const out: MeasurementChange[] = [];
  for (const [col, label] of Object.entries(MEASUREMENT_LABELS)) {
    if (col === 'weight_kg') continue; // peso entra no weightSummary
    const values: number[] = [];
    for (const row of rows) {
      const value = toFiniteNumber((row as unknown as Record<string, unknown>)[col]);
      if (value !== null) values.push(value);
    }
    if (values.length < 2) continue;
    const current = values[0]!; // rows vêm desc — o primeiro é o mais recente
    const initial = values[values.length - 1]!;
    const change = round1(current - initial);
    const changePct = initial === 0 ? null : round1(((current - initial) / initial) * 100);
    out.push({ label, unit: 'cm', initial, current, change, changePct });
  }
  return out;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Ritmo médio semanal (kg/semana) considerando o intervalo entre 1º e último registro. */
function weeklyRate(weightSeries: { date: string; weightKg: number }[]): number | null {
  if (weightSeries.length < 2) return null;
  const first = weightSeries[0]!;
  const last = weightSeries[weightSeries.length - 1]!;
  const days = Math.max(
    1,
    Math.round((Date.parse(last.date) - Date.parse(first.date)) / 86_400_000),
  );
  const change = last.weightKg - first.weightKg;
  return round1((change / (days / 7)));
}

function buildDataQuality(
  weightSeries: { date: string; weightKg: number }[],
  periodDays: number,
  bodyFatPct: number | null,
  checkinCount: number,
): ReportData['page2']['dataQuality'] {
  const coveragePct =
    weightSeries.length > 0 ? Math.round((weightSeries.length / periodDays) * 100) : null;

  const confidence: 'high' | 'medium' | 'low' =
    weightSeries.length >= 5 && checkinCount >= 5 ? 'high'
      : weightSeries.length >= 2 || checkinCount >= 2 ? 'medium'
      : 'low';

  const warnings: string[] = [];
  if (weightSeries.length < 3) {
    warnings.push('Poucos registros de peso no período — a tendência pode não refletir a realidade.');
  }
  if (bodyFatPct === null) {
    warnings.push('Sem avaliação de gordura corporal no período.');
  }

  return { coveragePct, confidence, warnings };
}

export async function aiSummary(ctx: StudentContext, operationId?: string): Promise<OutboundMessage[]> {
  if (!features.ai) throw new DomainError('O resumo por IA está indisponível no momento.');

  const periodDays = 30;
  const [checkins, measurements] = await Promise.all([
    listCheckins(ctx.student.id, periodDays),
    listMeasurements(ctx.student.id, 100),
  ]);
  const stats = computeProgress(checkins, measurements, periodDays);

  await sendProcessingStatus(ctx.channel.kind, ctx.channel.external_id, '✍️ Escrevendo sua leitura de progresso...');

  const summary = await generateProgressSummary(
    {
      studentName: ctx.student.full_name ?? 'Aluno',
      periodDays,
      ...stats,
      recentNotes: checkins.map((c) => c.notes).filter((n): n is string => Boolean(n)),
    },
    { studentId: ctx.student.id, operationId },
  );

  return [{ text: `${summary}\n\n${AI_DISCLAIMER_SHORT}`, parseMode: 'plain' }];
}

function formatShortDate(isoDate: string): string {
  const [, month, day] = isoDate.split('-');
  return `${day}/${month}`;
}
