import { sql } from 'drizzle-orm';
import { getDrizzleConnection } from '../db/drizzle/client.js';

/**
 * Ferramenta determinística de composição de alimentos (cadia-execution-plan.md
 * §4). A IA identifica os alimentos prováveis por foto — o que ela faz bem —
 * e este lookup ancora calorias/macros em dado real da fonte, em vez de
 * estimativa pura de visão computacional. Sem match, o chamador cai de volta
 * na estimativa visual já existente; este módulo nunca lança para "não
 * encontrado".
 */
export interface FoodCompositionItem {
  id: string;
  sourceCode: string;
  externalCode: string | null;
  name: string;
  portionBasisG: number;
  energyKcal: number | null;
  proteinG: number | null;
  carbohydrateG: number | null;
  lipidG: number | null;
  fiberG: number | null;
  micronutrients: Record<string, number>;
}

function normalize(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // remove diacríticos (combining marks)
    .trim()
    .toLowerCase();
}

function toItem(row: Record<string, unknown>): FoodCompositionItem {
  return {
    id: String(row.id),
    sourceCode: String(row.source_code),
    externalCode: (row.external_code as string | null) ?? null,
    name: String(row.name),
    portionBasisG: Number(row.portion_basis_g),
    energyKcal: row.energy_kcal === null ? null : Number(row.energy_kcal),
    proteinG: row.protein_g === null ? null : Number(row.protein_g),
    carbohydrateG: row.carbohydrate_g === null ? null : Number(row.carbohydrate_g),
    lipidG: row.lipid_g === null ? null : Number(row.lipid_g),
    fiberG: row.fiber_g === null ? null : Number(row.fiber_g),
    micronutrients: (row.micronutrients as Record<string, number> | null) ?? {},
  };
}

/**
 * Busca por nome (substring, sem acento/caixa). `limit` pequeno de propósito:
 * é para a IA escolher entre 2-3 candidatos plausíveis, não para paginar um
 * catálogo.
 */
export async function lookupFoodComposition(
  query: string,
  opts: { source?: string; limit?: number } = {},
): Promise<FoodCompositionItem[]> {
  const normalized = normalize(query);
  if (!normalized) return [];

  const { db } = getDrizzleConnection();
  const rows = opts.source
    ? (await db.execute(sql`
        select * from food_composition_items
        where name_normalized like ${'%' + normalized + '%'} and source_code = ${opts.source}
        limit ${opts.limit ?? 5}
      `)).rows
    : (await db.execute(sql`
        select * from food_composition_items
        where name_normalized like ${'%' + normalized + '%'}
        limit ${opts.limit ?? 5}
      `)).rows;

  return (rows as unknown as Array<Record<string, unknown>>).map(toItem);
}
