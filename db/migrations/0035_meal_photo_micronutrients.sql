-- 0035: micronutrientes na análise de refeição por foto (Fase 4/Sprint 15 do
-- cadia-execution-plan.md — "Macro e micronutrientes", conforme reforçado
-- pelo usuário). Faixas continuam só para calorias/macros (é o número
-- acionável); micronutrientes entram como estimativa pontual, mesmo padrão
-- flexível de food_composition_items.micronutrients (0031).

alter table public.meal_photos
  add column if not exists estimated_micronutrients jsonb not null default '{}'::jsonb;
