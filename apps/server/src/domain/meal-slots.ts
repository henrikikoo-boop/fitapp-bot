import type { DietMeal } from '../lib/db.js';

/** Identificador estável de refeição (Etapa 8) — sobrevive a reorder/rename parcial. */
export function slugifyMealSlot(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'refeicao';
}

/**
 * Garante `slot_key` em cada refeição. Usa o slug do nome com desambiguação
 * (`cafe-da-manha`, `cafe-da-manha-2`, …). Preserva chave já gravada.
 */
export function ensureMealSlotKeys<T extends DietMeal>(meals: readonly T[]): Array<T & { slot_key: string }> {
  const seen = new Map<string, number>();
  return meals.map((meal, index) => {
    const existing = meal.slot_key?.trim();
    let key = existing && existing.length > 0 ? existing : slugifyMealSlot(meal.name || `refeicao-${index}`);
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count > 1 && !existing) key = `${key}-${count}`;
    return { ...meal, slot_key: key };
  });
}

/** Extrai hora local 0–23 de `meals[].time` (`"12:30"`, `"12h"`, `"12"`). */
export function parseMealHour(time: string | undefined | null): number | null {
  if (!time) return null;
  const m = String(time).trim().match(/^(\d{1,2})(?::(\d{2}))?/);
  if (!m) return null;
  const h = Number(m[1]);
  if (!Number.isInteger(h) || h < 0 || h > 23) return null;
  return h;
}

/** Horários-padrão quando o plano não traz `time` (café/almoço/lanche/jantar). */
export const DEFAULT_MEAL_HOURS = [8, 12, 16, 20] as const;
