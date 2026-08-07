-- Etapa 2 (PLANO_MELHORIAS_UX_TRACKING.md): registro incremental de métricas
-- ao longo do dia — água é o primeiro caso, mas a tabela é genérica por
-- `metric_key` para não precisar de uma migration nova a cada métrica futura
-- do mesmo formato (um valor, um horário).
create table if not exists public.daily_metric_logs (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.students(id) on delete cascade,
  metric_key  text not null check (metric_key in ('water_ml')),
  value       numeric(8,1) not null check (value > 0),
  logged_at   timestamptz not null default now(),
  source      text not null default 'quick_add' check (source in ('checkin', 'quick_add')),
  created_at  timestamptz not null default now()
);

-- Soma do dia por aluno+métrica é a consulta de leitura mais comum (/agua,
-- resumo do check-in) — índice cobre student_id+metric_key e ordena por
-- logged_at para também servir "últimos registros" sem scan extra.
create index if not exists daily_metric_logs_student_metric_idx
  on public.daily_metric_logs (student_id, metric_key, logged_at desc);

alter table public.daily_metric_logs enable row level security;
