import { sql } from 'drizzle-orm';
import { getDrizzleConnection } from '../db/drizzle/client.js';

/**
 * Catálogo de exercícios (Etapa 5, PLANO_MELHORIAS_UX_TRACKING.md /
 * PLANO_CATALOGO_EXERCICIOS.md). Mesmo papel que `repos/food-composition.ts`
 * cumpre pra dieta: ancora a geração de treino da IA em dado real do banco
 * em vez de nome livre inventado, sem impedir a IA de escolher — ela recebe
 * candidatos e decide por `exercise_id`.
 */
export interface Exercise {
  id: string;
  sourceCode: string;
  externalCode: string;
  name: string;
  aliases: string[];
  movementPattern: string;
  primaryMuscle: string | null;
  secondaryMuscles: string[];
  equipment: string[];
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  unilateral: boolean;
  compound: boolean;
  contraindicationTags: string[];
  techniqueRequirements: string[];
  instructions: string;
  alternatives: string[];
  imageUrl: string | null;
  videoUrl: string | null;
}

function normalize(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();
}

function toExercise(row: Record<string, unknown>): Exercise {
  return {
    id: String(row.id),
    sourceCode: String(row.source_code),
    externalCode: String(row.external_code),
    name: String(row.name),
    aliases: (row.aliases as string[] | null) ?? [],
    movementPattern: String(row.movement_pattern),
    primaryMuscle: (row.primary_muscle as string | null) ?? null,
    secondaryMuscles: (row.secondary_muscles as string[] | null) ?? [],
    equipment: (row.equipment as string[] | null) ?? [],
    difficulty: row.difficulty as Exercise['difficulty'],
    unilateral: Boolean(row.unilateral),
    compound: Boolean(row.compound),
    contraindicationTags: (row.contraindication_tags as string[] | null) ?? [],
    techniqueRequirements: (row.technique_requirements as string[] | null) ?? [],
    instructions: String(row.instructions),
    alternatives: (row.alternatives as string[] | null) ?? [],
    imageUrl: (row.image_url as string | null) ?? null,
    videoUrl: (row.video_url as string | null) ?? null,
  };
}

/** Colunas base + músculo primário/secundários agregados — reaproveitado por todas as consultas abaixo. */
const BASE_SELECT = sql`
  select e.*,
    (select muscle_group_id from exercise_muscles em where em.exercise_id = e.id and em.role = 'primary' limit 1) as primary_muscle,
    coalesce((select array_agg(em.muscle_group_id) from exercise_muscles em where em.exercise_id = e.id and em.role = 'secondary'), '{}') as secondary_muscles
  from exercises e
`;

/** Busca por nome/alias (substring, sem acento/caixa) — pra comando de busca livre, não pra candidatos da IA. */
export async function lookupExercises(query: string, limit = 10): Promise<Exercise[]> {
  const normalized = normalize(query);
  if (!normalized) return [];
  const { db } = getDrizzleConnection();
  const rows = (await db.execute(sql`
    ${BASE_SELECT}
    where e.name_normalized like ${'%' + normalized + '%'}
      or exists (select 1 from unnest(e.aliases) a where lower(a) like ${'%' + normalized + '%'})
    order by e.name
    limit ${limit}
  `)).rows;
  return (rows as unknown as Array<Record<string, unknown>>).map(toExercise);
}

export async function getExerciseById(id: string): Promise<Exercise | null> {
  const { db } = getDrizzleConnection();
  const row = (await db.execute(sql`${BASE_SELECT} where e.id = ${id} limit 1`)).rows[0];
  return row ? toExercise(row as unknown as Record<string, unknown>) : null;
}

/** Valida um lote de ids de uma vez — usado pra revalidar exercise_id em saída de IA (Fase 4). */
export async function getExercisesByIds(ids: readonly string[]): Promise<Exercise[]> {
  if (ids.length === 0) return [];
  const { db } = getDrizzleConnection();
  // Drizzle/pg não embute JS array como uuid[] em `= any($1)` — vira scalar e
  // o Postgres responde `op ANY/ALL (array) requires array on right side`.
  // `IN (...)` com um placeholder por id é o caminho estável aqui.
  const rows = (await db.execute(sql`
    ${BASE_SELECT}
    where e.id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
  `)).rows;
  return (rows as unknown as Array<Record<string, unknown>>).map(toExercise);
}

export interface ExerciseCandidateFilter {
  muscleGroups?: readonly string[];
  equipment?: readonly string[];
  difficulty?: Exercise['difficulty'];
  excludeContraindications?: readonly string[];
  limit?: number;
}

/**
 * Candidatos pra IA escolher (Fase 4) — filtra por músculo-alvo/equipamento/
 * dificuldade e por contraindicação (exclui exercício cuja tag bate com
 * alguma restrição do aluno). Sem `muscleGroups`, devolve candidatos de
 * qualquer grupo (uso genérico de "me dá algo pra hoje").
 */
export async function listExerciseCandidates(filter: ExerciseCandidateFilter): Promise<Exercise[]> {
  const { db } = getDrizzleConnection();
  const conditions = [];
  if (filter.muscleGroups?.length) {
    const groups = [...filter.muscleGroups];
    conditions.push(sql`exists (
      select 1 from exercise_muscles em
      where em.exercise_id = e.id and em.role = 'primary'
        and em.muscle_group_id in (${sql.join(groups.map((g) => sql`${g}`), sql`, `)})
    )`);
  }
  if (filter.equipment?.length) {
    // overlap (`&&`) exige text[] tipado — `ARRAY[...]::text[]` via placeholders.
    const eq = [...filter.equipment];
    conditions.push(sql`e.equipment && array[${sql.join(eq.map((item) => sql`${item}`), sql`, `)}]::text[]`);
  }
  if (filter.difficulty) {
    conditions.push(sql`e.difficulty = ${filter.difficulty}`);
  }
  if (filter.excludeContraindications?.length) {
    const tags = [...filter.excludeContraindications];
    conditions.push(sql`not (e.contraindication_tags && array[${sql.join(tags.map((t) => sql`${t}`), sql`, `)}]::text[])`);
  }

  const whereClause = conditions.length
    ? sql`where ${sql.join(conditions, sql` and `)}`
    : sql``;

  const rows = (await db.execute(sql`
    ${BASE_SELECT}
    ${whereClause}
    order by e.compound desc, e.name
    limit ${filter.limit ?? 40}
  `)).rows;
  return (rows as unknown as Array<Record<string, unknown>>).map(toExercise);
}

export async function catalogIsEmpty(): Promise<boolean> {
  const { db } = getDrizzleConnection();
  const row = (await db.execute(sql`select exists(select 1 from exercises) as has_rows`)).rows[0] as { has_rows: boolean };
  return !row.has_rows;
}
