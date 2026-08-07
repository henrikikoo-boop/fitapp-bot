import type { Exercise } from '../repos/exercises.js';

/**
 * Seleção determinística de candidatos por músculo-alvo (Etapa 5, Fase 4).
 * Puro: recebe o pool já filtrado por `repos/exercises.ts` (equipamento,
 * dificuldade, contraindicação) e só garante cobertura equilibrada entre os
 * grupos musculares pedidos — sem isso, um pool com muito exercício de
 * peito afogaria a lista e a IA nunca veria opção de costas/perna.
 */
export function pickCandidates(
  pool: readonly Exercise[],
  targetMuscleGroups: readonly string[],
  maxPerGroup = 4,
): Exercise[] {
  const seen = new Set<string>();
  const out: Exercise[] = [];

  for (const group of targetMuscleGroups) {
    const forGroup = pool.filter((ex) => ex.primaryMuscle === group && !seen.has(ex.id));
    // `pool` já vem ordenado com composto primeiro (repos/exercises.ts); preserva a ordem.
    for (const ex of forGroup.slice(0, maxPerGroup)) {
      seen.add(ex.id);
      out.push(ex);
    }
  }

  return out;
}

/** Normaliza um nome de exercício pra comparar com `name_normalized`/aliases sem depender de acento/caixa. */
export function normalizeExerciseName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();
}
