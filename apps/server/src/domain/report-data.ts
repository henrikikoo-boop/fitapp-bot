import type { AdherenceBarrier, AdherenceArea, AdherenceEventRow } from '../repos/adherence.js';
import type { StoredWeeklyMetrics } from '../repos/weekly-metrics.js';
import type { GoalKind } from '../lib/db.js';
import { barrierLabel, suggestFirstCommitment } from './barriers.js';

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export interface WeightSummary {
  initialKg: number | null;
  currentKg: number | null;
  changeKg: number | null;
  changePct: number | null;
  weeklyRateKg: number | null;
  minimumKg: number | null;
  maximumKg: number | null;
  averageKg: number | null;
  recordCount: number;
}

export interface MeasurementChange {
  label: string;
  unit: string;
  initial: number | null;
  current: number | null;
  change: number | null;
  changePct: number | null;
}

export interface BodyCompositionPoint {
  label: string;
  weightKg: number;
  /** null quando não há dobra cutânea recente o bastante pra estimar — o ponto ainda entra no gráfico, só sem a pilha de composição. */
  fatMassKg: number | null;
  leanMassKg: number | null;
}

export interface ReportIndicators {
  bmi: number | null;
  bmiBand: string | null;
  bmrKcal: number | null;
  tdeeKcal: number | null;
  whr: number | null;
  whrBand: string | null;
}

/** Página 2 — Evolução de peso: variação, mínima, máxima, média. */
export function computeWeightSummary(weightSeries: { weightKg: number }[]): WeightSummary {
  const values = weightSeries.map((p) => p.weightKg);
  if (values.length === 0) {
    return {
      initialKg: null, currentKg: null, changeKg: null, changePct: null,
      weeklyRateKg: null, minimumKg: null, maximumKg: null, averageKg: null,
      recordCount: 0,
    };
  }
  const initialKg = values[0]!;
  const currentKg = values[values.length - 1]!;
  const changeKg = round1(currentKg - initialKg);
  const changePct = initialKg === 0 ? null : round1(((currentKg - initialKg) / initialKg) * 100);
  const minimumKg = round1(Math.min(...values));
  const maximumKg = round1(Math.max(...values));
  const averageKg = round1(values.reduce((a, b) => a + b, 0) / values.length);

  return {
    initialKg: round1(initialKg), currentKg: round1(currentKg), changeKg, changePct,
    weeklyRateKg: null, minimumKg, maximumKg, averageKg, recordCount: values.length,
  };
}

export interface ReportData {
  studentName: string | null;
  generatedAt: Date;
  rangeLabel: string;
  rangeDays: number;

  page1: {
    goal: string | null;
    strategyTitle: string | null;
    strategySource: string | null;
    initialWeightKg: number | null;
    currentWeightKg: number | null;
    weightChangeKg: number | null;
    adherencePct: number | null;
    daysRegistered: number;
    mainProgress: string | null;
    mainBarrier: string | null;
    indicators: ReportIndicators;
  };

  /** Composição corporal — peso e composição unificados num único gráfico (Etapa 3). */
  page2: {
    points: BodyCompositionPoint[];
    summary: WeightSummary;
    dataQuality: { coveragePct: number | null; confidence: 'low' | 'medium' | 'high'; warnings: string[] };
    bodyFatPct: number | null;
    bodyFatSource: string | null;
  };

  page3: {
    current: { label: string; value: string }[];
    changes: MeasurementChange[];
  };

  page4: AdherenceSummary & {
    weeks: { weekLabel: string; adherencePct: number | null; daysRegistered: number; recoveredAfterGap: boolean }[];
    /** Etapa 8 — aderência por slot de refeição (quando há meal_logs no período). */
    mealSlots?: { mealName: string; asPlannedPct: number | null; loggedDays: number }[];
  };

  page5: NextCycleSummary;

  notes: string[];
}

/**
 * Agregações do relatório de 6 páginas (cadia-refactor.md §12). Puro: recebe
 * dados já buscados pelo chamador (flows/progress.ts) e devolve os rótulos e
 * números prontos para o template HTML (domain/report-html.ts).
 */

const AREA_LABELS: Record<AdherenceArea, string> = {
  breakfast: 'Café da manhã', lunch: 'Almoço', dinner: 'Jantar', snacks: 'Lanches',
  training: 'Treino', hydration: 'Hidratação', sleep: 'Sono', general: 'Geral',
};

const WEEKDAY_LABELS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export const GOAL_LABELS: Record<GoalKind, string> = {
  fat_loss: 'Emagrecimento', muscle_gain: 'Ganho de massa', maintenance: 'Manutenção',
  health: 'Saúde geral', performance: 'Performance',
};

export const STRATEGY_SOURCE_LABELS: Record<string, string> = {
  user_defined: 'Definida por você', imported_professional: 'Importada de profissional',
  imported_other: 'Importada de outro app', cadia_assisted: 'Com ajuda da Cadia',
};

export interface AdherenceSummary {
  mostConsistentArea: string | null;
  hardestWeekday: string | null;
  recurringBarriers: { label: string; count: number }[];
  recoveryCount: number;
  topBarrier: AdherenceBarrier | null;
}

/** Página 5 — Aderência: consistência por área, dia mais difícil, barreiras recorrentes, recuperações. */
export function summarizeAdherence(events: readonly AdherenceEventRow[], weeks: readonly StoredWeeklyMetrics[]): AdherenceSummary {
  const byArea = new Map<AdherenceArea, { completed: number; total: number }>();
  const byWeekday = new Map<number, { missed: number; total: number }>();
  const barrierCounts = new Map<AdherenceBarrier, number>();

  for (const event of events) {
    const areaStats = byArea.get(event.area) ?? { completed: 0, total: 0 };
    areaStats.total += 1;
    if (event.result === 'completed') areaStats.completed += 1;
    byArea.set(event.area, areaStats);

    const weekday = new Date(`${event.referenceDate}T00:00:00Z`).getUTCDay();
    const weekdayStats = byWeekday.get(weekday) ?? { missed: 0, total: 0 };
    weekdayStats.total += 1;
    if (event.result === 'missed') weekdayStats.missed += 1;
    byWeekday.set(weekday, weekdayStats);

    if (event.barrier) barrierCounts.set(event.barrier, (barrierCounts.get(event.barrier) ?? 0) + 1);
  }

  let mostConsistentArea: string | null = null;
  let bestRate = -1;
  for (const [area, stats] of byArea) {
    if (stats.total < 2) continue;
    const rate = stats.completed / stats.total;
    if (rate > bestRate) { bestRate = rate; mostConsistentArea = AREA_LABELS[area]; }
  }

  let hardestWeekday: string | null = null;
  let worstRate = -1;
  for (const [weekday, stats] of byWeekday) {
    if (stats.total < 2) continue;
    const rate = stats.missed / stats.total;
    if (rate > worstRate) { worstRate = rate; hardestWeekday = WEEKDAY_LABELS[weekday]!; }
  }

  const sortedBarriers = [...barrierCounts.entries()].sort((a, b) => b[1] - a[1]);
  const recurringBarriers = sortedBarriers.slice(0, 3).map(([barrier, count]) => ({ label: barrierLabel(barrier), count }));
  const topBarrier = sortedBarriers[0]?.[0] ?? null;

  const recoveryCount = weeks.filter((w) => w.recoveredAfterGap).length;

  return { mostConsistentArea, hardestWeekday, recurringBarriers, recoveryCount, topBarrier };
}

/** Página 1 — "Principal avanço": o sinal mais concreto e positivo do período, nessa ordem de prioridade. */
export function deriveMainProgress(input: {
  weightChangeKg: number | null;
  goal: GoalKind | null;
  checkinStreak: number;
  adherencePct: number | null;
}): string | null {
  const { weightChangeKg, goal, checkinStreak, adherencePct } = input;
  if (weightChangeKg !== null && goal === 'fat_loss' && weightChangeKg <= -0.5) {
    return `Perdeu ${Math.abs(weightChangeKg).toFixed(1)} kg no período.`;
  }
  if (weightChangeKg !== null && goal === 'muscle_gain' && weightChangeKg >= 0.5) {
    return `Ganhou ${weightChangeKg.toFixed(1)} kg no período.`;
  }
  if (checkinStreak >= 5) return `Sequência de ${checkinStreak} dias seguidos de check-in.`;
  if (adherencePct !== null && adherencePct >= 70) return `Aderência média de ${adherencePct}% à dieta no período.`;
  return null;
}

export interface NextCycleSummary {
  whatWorked: string | null;
  whatHindered: string | null;
  nextPriority: string;
  commitment: string;
  reviewDate: string | null;
}

/** Página 6 — Próximo ciclo. */
export function buildNextCycleSummary(input: {
  mostConsistentArea: string | null;
  topBarrier: AdherenceBarrier | null;
  currentCommitment: string | null;
  reviewDate: string | null;
}): NextCycleSummary {
  const whatWorked = input.mostConsistentArea
    ? `${input.mostConsistentArea} foi a área mais consistente no período.`
    : null;
  const whatHindered = input.topBarrier
    ? `${barrierLabel(input.topBarrier)} foi a barreira que mais apareceu.`
    : null;
  const commitment = input.currentCommitment
    ?? (input.topBarrier ? suggestFirstCommitment(input.topBarrier) : 'Continuar registrando o check-in todos os dias.');
  const nextPriority = input.topBarrier
    ? `Focar em lidar com: ${barrierLabel(input.topBarrier)}.`
    : 'Manter a consistência dos registros.';

  return { whatWorked, whatHindered, nextPriority, commitment, reviewDate: input.reviewDate };
}
