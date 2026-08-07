-- 0027: limpeza complementar à 0026.
--
-- messages.coach_id e scheduled_jobs.coach_id não apareciam no levantamento
-- original de cadia-execution-plan.md §2.2 (oversight do plano) e não têm
-- nenhum vínculo com a engine de billing PL/pgSQL que motivou adiar as
-- outras colunas coach_id para o Sprint 3 — são colunas simples, sem CHECK
-- de dono exclusivo (diferente de report_snapshots/mobile_device_tokens),
-- já órfãs (a FK para coaches já foi removida em cascata na 0026). Seguro
-- remover agora.

alter table public.messages drop column if exists coach_id;
alter table public.scheduled_jobs drop column if exists coach_id;
