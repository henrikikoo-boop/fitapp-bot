import type { Anamnesis, Plan, Student } from '../lib/db.js';
import { ageFromBirthDate, macroTargets, totalDailyEnergyExpenditure, type MacroTargets } from './nutrition.js';

/**
 * Orçamento diário de macros — a base determinística do consultor
 * conversacional (cadia-execution-plan.md, Fase 4: "getDailyMacroBudget").
 *
 * Puro de propósito: quem calcula quanto ainda cabe no dia é este módulo, não
 * o modelo de linguagem. A IA só interpreta a pergunta em texto livre e narra
 * o resultado — ela nunca inventa a aritmética (mesmo racional de
 * domain/nutrition.ts).
 */
export interface DailyMacroBudget {
  target: MacroTargets;
  consumed: MacroTargets;
  remaining: MacroTargets;
  /** true quando algum macro já passou do alvo do dia. */
  exceeded: boolean;
}

/**
 * Alvo do dia: usa o plano ativo quando existir (é o que o aluno realmente
 * está seguindo), cai para o cálculo por TDEE só na ausência de um.
 */
export function resolveDailyMacroTarget(
  student: Student,
  anamnesis: Anamnesis | null,
  activePlan: Pick<Plan, 'target_kcal' | 'target_protein_g' | 'target_carbs_g' | 'target_fat_g'> | null,
): MacroTargets | null {
  if (activePlan?.target_kcal && activePlan.target_protein_g && activePlan.target_carbs_g && activePlan.target_fat_g) {
    return {
      kcal: activePlan.target_kcal,
      proteinG: activePlan.target_protein_g,
      carbsG: activePlan.target_carbs_g,
      fatG: activePlan.target_fat_g,
    };
  }

  if (!anamnesis?.weight_kg || !anamnesis.activity_level || !anamnesis.goal || !student.birth_date || !student.height_cm || !student.sex) {
    return null;
  }

  const tdee = totalDailyEnergyExpenditure({
    weightKg: anamnesis.weight_kg,
    heightCm: student.height_cm,
    ageYears: ageFromBirthDate(student.birth_date),
    sex: student.sex,
    activityLevel: anamnesis.activity_level,
  });
  return macroTargets(tdee, anamnesis.goal, anamnesis.weight_kg);
}

function clampNonNegative(value: number): number {
  return Math.max(0, Math.round(value));
}

/** Consumido - alvo, sem deixar remaining negativo mentir como se sobrasse espaço. */
export function computeDailyMacroBudget(target: MacroTargets, consumed: MacroTargets): DailyMacroBudget {
  const remaining: MacroTargets = {
    kcal: clampNonNegative(target.kcal - consumed.kcal),
    proteinG: clampNonNegative(target.proteinG - consumed.proteinG),
    carbsG: clampNonNegative(target.carbsG - consumed.carbsG),
    fatG: clampNonNegative(target.fatG - consumed.fatG),
  };
  const exceeded = consumed.kcal > target.kcal || consumed.proteinG > target.proteinG
    || consumed.carbsG > target.carbsG || consumed.fatG > target.fatG;
  return { target, consumed, remaining, exceeded };
}
