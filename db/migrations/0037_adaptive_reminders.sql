-- 0037: lembretes adaptativos (Fase 4/Sprint 17 do cadia-execution-plan.md;
-- cadia-refactor.md §13 "canUseAdaptiveReminders"). Um contador simples de
-- lembretes seguidos sem check-in é o suficiente para o bot parar de
-- insistir todo dia com quem já não está respondendo.

alter table public.students
  add column if not exists consecutive_missed_checkins integer not null default 0
    check (consecutive_missed_checkins >= 0);
