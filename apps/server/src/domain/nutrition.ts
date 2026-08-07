import type { ActivityLevel, BiologicalSex, GoalKind } from '../lib/db.js';

/**
 * Cálculos de referência para dieta.
 *
 * Servem a dois propósitos: alimentar o painel do coach com um ponto de
 * partida, e — no fluxo com IA — dar ao modelo alvos numéricos já calculados
 * em vez de deixar ele inventar calorias. Modelo de linguagem erra aritmética;
 * esta parte não pode errar.
 */

export interface EnergyInput {
  weightKg: number;
  heightCm: number;
  ageYears: number;
  sex: BiologicalSex;
  activityLevel: ActivityLevel;
}

/** Fatores clássicos de atividade aplicados sobre a TMB. */
const ACTIVITY_FACTOR: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  high: 1.725,
  athlete: 1.9,
};

/**
 * Ajuste calórico por objetivo, como fração do gasto total.
 * Déficit e superávit ficam deliberadamente moderados: -20% e +10%. Cortes
 * agressivos são exatamente o que não queremos que a IA proponha sozinha.
 */
const GOAL_ADJUSTMENT: Record<GoalKind, number> = {
  fat_loss: -0.2,
  muscle_gain: 0.1,
  maintenance: 0,
  health: 0,
  performance: 0.05,
};

/**
 * Taxa metabólica basal por Mifflin-St Jeor — a equação com melhor acurácia
 * para população geral não-atlética.
 */
export function basalMetabolicRate(input: EnergyInput): number {
  const { weightKg, heightCm, ageYears, sex } = input;
  const base = 10 * weightKg + 6.25 * heightCm - 5 * ageYears;
  // Para 'other' usamos a média dos dois coeficientes: sem dado melhor,
  // é a escolha menos enviesada.
  const sexOffset = sex === 'male' ? 5 : sex === 'female' ? -161 : -78;
  return Math.round(base + sexOffset);
}

export function totalDailyEnergyExpenditure(input: EnergyInput): number {
  return Math.round(basalMetabolicRate(input) * ACTIVITY_FACTOR[input.activityLevel]);
}

export interface MacroTargets {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

/**
 * Distribui macros a partir do alvo calórico.
 *
 * Proteína e gordura são ancoradas no peso corporal (g/kg) porque são as que
 * têm piso fisiológico; o carboidrato recebe o que sobra. Se sobrar pouco,
 * a gordura cede antes — nunca a proteína.
 */
export function macroTargets(
  tdee: number,
  goal: GoalKind,
  weightKg: number,
): MacroTargets {
  const kcal = Math.round(tdee * (1 + GOAL_ADJUSTMENT[goal]));

  const proteinPerKg = goal === 'muscle_gain' || goal === 'fat_loss' ? 2.0 : 1.6;
  const proteinG = Math.round(weightKg * proteinPerKg);

  let fatG = Math.round(weightKg * 0.8);
  const fatFloorG = Math.round(weightKg * 0.6); // piso para função hormonal

  let carbsG = Math.round((kcal - proteinG * 4 - fatG * 9) / 4);

  if (carbsG < 50) {
    // Cede gordura até o piso antes de deixar o carboidrato irrealista baixo.
    const deficitKcal = (50 - carbsG) * 4;
    const fatReductionG = Math.min(fatG - fatFloorG, Math.ceil(deficitKcal / 9));
    fatG -= Math.max(0, fatReductionG);
    carbsG = Math.round((kcal - proteinG * 4 - fatG * 9) / 4);
  }

  return { kcal, proteinG, carbsG: Math.max(carbsG, 0), fatG: Math.max(fatG, 0) };
}

export function ageFromBirthDate(birthDate: string, now = new Date()): number {
  const born = new Date(birthDate);
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - born.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < born.getUTCDate())) age--;
  return age;
}

export function bodyMassIndex(weightKg: number, heightCm: number): number {
  const heightM = heightCm / 100;
  return Number((weightKg / (heightM * heightM)).toFixed(1));
}

/**
 * Faixas da OMS. Usado só para contexto no relatório — nunca como diagnóstico,
 * e a interface deixa isso explícito.
 */
export function bmiBand(bmi: number): string {
  if (bmi < 18.5) return 'abaixo do peso';
  if (bmi < 25) return 'peso normal';
  if (bmi < 30) return 'sobrepeso';
  if (bmi < 35) return 'obesidade grau I';
  if (bmi < 40) return 'obesidade grau II';
  return 'obesidade grau III';
}

/** Relação cintura-quadril — indicador de distribuição de gordura, cintura/quadril em cm. */
export function waistHipRatio(waistCm: number, hipCm: number): number {
  return Number((waistCm / hipCm).toFixed(2));
}

/**
 * Faixa de risco cardiometabólico da OMS por RCQ (WHO, 2008 — Waist
 * Circumference and Waist-Hip Ratio report). Contexto, não diagnóstico —
 * mesma ressalva de `bmiBand`.
 */
export function waistHipRiskBand(ratio: number, sex: BiologicalSex | null): string {
  const threshold = sex === 'female' ? 0.85 : 0.9; // 'other'/null usa o corte masculino (mais conservador)
  return ratio > threshold ? 'risco cardiometabólico elevado' : 'risco cardiometabólico baixo';
}
