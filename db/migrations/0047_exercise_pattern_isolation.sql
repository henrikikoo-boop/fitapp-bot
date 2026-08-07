-- Etapa 5 (PLANO_MELHORIAS_UX_TRACKING.md): o enum movement_pattern
-- (0045_exercise_catalog.sql) seguiu o PLANO_CATALOGO_EXERCICIOS.md à risca
-- (squat/hinge/hpush/vpush/hpull/vpull/lunge/carry/core/cardio/mobility),
-- mas essa lista não tem um valor pra exercício de isolamento de membro
-- (rosca, tríceps pulley, cadeira extensora, elevação lateral, panturrilha,
-- abdução/adução de quadril) — não são "core" (tronco), são acessórios de
-- articulação única. Precisa de migration própria: Postgres não deixa usar
-- um valor de enum recém-adicionado na mesma transação que o adiciona.
alter type public.exercise_movement_pattern add value 'isolation';
