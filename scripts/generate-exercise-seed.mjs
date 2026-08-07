#!/usr/bin/env node
// Gera db/migrations/0046_exercise_seed.sql a partir de data/exercises/fitapp-core.mjs.
// Rodar de novo sempre que o arquivo de dados mudar — o script sobrescreve a
// migration inteira (0046), então só deve ser executado antes dela já ter
// sido aplicada em produção (mesma regra de qualquer migration ainda não
// publicada). Ver PLANO_CATALOGO_EXERCICIOS.md, Fase 2.

import { writeFileSync } from 'node:fs';
import { exercises } from '../data/exercises/fitapp-core.mjs';

function normalize(name) {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .trim();
}

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function sqlArray(values) {
  if (!values || values.length === 0) return "'{}'";
  return `array[${values.map((v) => sqlString(v)).join(', ')}]`;
}

const byCode = new Map(exercises.map((e) => [e.code, e]));

const exerciseRows = exercises.map((ex) => {
  const alternativeNames = (ex.alternatives ?? []).map((code) => byCode.get(code)?.name ?? code);
  return `  (
    'fitapp-core', ${sqlString(ex.code)}, ${sqlString(ex.name)}, ${sqlString(normalize(ex.name))},
    ${sqlArray(ex.aliases)}, '${ex.pattern}', ${sqlArray(ex.equipment)},
    '${ex.difficulty}', ${ex.unilateral ? 'true' : 'false'}, ${ex.compound ? 'true' : 'false'},
    ${sqlArray(ex.contraindications)}, ${sqlArray(ex.technique)},
    ${sqlString(ex.instructions)}, ${sqlArray(alternativeNames)}
  )`;
}).join(',\n');

const muscleRows = exercises.flatMap((ex) => {
  const rows = [`  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = ${sqlString(ex.code)}), ${sqlString(ex.primary)}, 'primary')`];
  for (const secondary of ex.secondary ?? []) {
    rows.push(`  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = ${sqlString(ex.code)}), ${sqlString(secondary)}, 'secondary')`);
  }
  return rows;
}).join(',\n');

const sql = `-- Etapa 5 (PLANO_MELHORIAS_UX_TRACKING.md) / Fase 2 do PLANO_CATALOGO_EXERCICIOS.md:
-- seed curado de exercícios (fonte fitapp-core). Gerado por
-- scripts/generate-exercise-seed.mjs a partir de data/exercises/fitapp-core.mjs
-- — não editar este arquivo à mão, editar o .mjs e rodar o script de novo.
--
-- Cobertura: ${exercises.length} exercícios cobrindo os principais padrões de movimento
-- (agachamento, dobradiça de quadril, empurrar/puxar horizontal e vertical,
-- avanço, carregada, core, isolamento superior/inferior, cardio, mobilidade).
-- Curadoria própria (fitapp-core), não atribuída a nenhuma obra de terceiros —
-- ver nota de risco no PLANO_CATALOGO_EXERCICIOS.md §7 sobre dados de
-- fitness não poderem ser inventados sem curadoria.

insert into public.exercises (
  source_code, external_code, name, name_normalized,
  aliases, movement_pattern, equipment,
  difficulty, unilateral, compound,
  contraindication_tags, technique_requirements,
  instructions, alternatives
) values
${exerciseRows}
on conflict (source_code, external_code) do nothing;

insert into public.exercise_muscles (exercise_id, muscle_group_id, role) values
${muscleRows}
on conflict (exercise_id, muscle_group_id, role) do nothing;
`;

writeFileSync(new URL('../db/migrations/0046_exercise_seed.sql', import.meta.url), sql);
console.log(`Gerado db/migrations/0046_exercise_seed.sql com ${exercises.length} exercícios.`);
