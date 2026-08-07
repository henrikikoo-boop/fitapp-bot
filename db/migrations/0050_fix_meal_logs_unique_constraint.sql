-- Corrige meal_logs: a constraint unique(student_id, plan_id, meal_slot_key,
-- reference_date) da 0049 não protege quem não tem plano de dieta ativo —
-- Postgres trata NULL como distinto em unique constraints, então todo aluno
-- sem plano (plan_id sempre null nesse caminho, ver flows/meal-tracking.ts
-- `startMealLog`) tem CADA upsertMealLog() inserindo uma linha nova em vez
-- de atualizar a existente. Resultado prático: summarizeMealSlotAdherence()
-- (que agrupa só por meal_slot_key, sem filtrar por data) conta um "dia
-- registrado" a mais a cada vez que o aluno sem plano registra a mesma
-- refeição/slot no mesmo dia, inflando o percentual de aderência reportado.
--
-- plan_id não precisa fazer parte da identidade lógica do registro — um
-- aluno só tem uma refeição real por slot por dia, independente de qual
-- plano estava ativo no momento do registro (ele pode até mudar de plano no
-- meio do dia). Constraint corrigida ignora plan_id; a coluna continua
-- existindo, só não entra mais na unicidade.
alter table public.meal_logs
  drop constraint if exists meal_logs_student_id_plan_id_meal_slot_key_reference_date_key;

alter table public.meal_logs
  add constraint meal_logs_student_slot_date_key unique (student_id, meal_slot_key, reference_date);
