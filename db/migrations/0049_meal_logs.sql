-- 0049: Etapa 8 — registro de refeição ligado ao plano (meal_logs) + lembrete opt-in.
--
-- meal_logs: aderência por slot do dia, com ou sem foto.
-- meal_photos.meal_log_id: liga análise de IA opcional ao registro do slot.
-- students.wants_meal_reminder: opt-in (default false) para lembrete por horário.

create table if not exists public.meal_logs (
  id                uuid primary key default gen_random_uuid(),
  student_id        uuid not null references public.students(id) on delete cascade,
  plan_id           uuid references public.plans(id) on delete set null,
  meal_slot_key     text not null,
  meal_name         text not null,
  reference_date    date not null,
  status            text not null check (status in ('as_planned', 'substituted', 'skipped')),
  meal_photo_id     uuid references public.meal_photos(id) on delete set null,
  notes             text,
  logged_at         timestamptz not null default now(),
  unique (student_id, plan_id, meal_slot_key, reference_date)
);

create index if not exists meal_logs_student_date_idx
  on public.meal_logs (student_id, reference_date desc);

create index if not exists meal_logs_student_slot_idx
  on public.meal_logs (student_id, meal_slot_key, reference_date desc);

alter table public.meal_photos
  add column if not exists meal_log_id uuid references public.meal_logs(id) on delete set null;

alter table public.students
  add column if not exists wants_meal_reminder boolean not null default false;

alter table public.meal_logs enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.meal_logs to service_role;
  end if;
end;
$$;
