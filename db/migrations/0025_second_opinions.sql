-- 0025: segundas opiniões de IA sobre o plano ativo (dieta ou treino).
--
-- Sprint 4 (PLANO_SPRINTS.md): cota second_opinions = 2/mês no plano Full.
-- A IA nunca substitui o profissional; veredito "concerning" marca
-- review_status = pending para revisão humana antes de valer como alerta.
-- Additive only; migrações anteriores são imutáveis.

create table public.second_opinions (
  id                    uuid primary key default gen_random_uuid(),
  student_id            uuid not null references public.students (id) on delete cascade,
  ai_generation_id      uuid references public.ai_generations (id) on delete set null,
  coach_id              uuid references public.coaches (id) on delete set null,
  plan_id               uuid references public.plans (id) on delete set null,
  kind                  text not null check (kind in ('diet', 'workout')),
  overall_assessment    text not null default 'on_track'
                        check (overall_assessment in ('on_track', 'needs_tweaks', 'concerning')),
  strengths             text[] not null default '{}',
  concerns              text[] not null default '{}',
  suggested_adjustments text[] not null default '{}',
  summary               text not null,
  guardrail_flags       text[] not null default '{}',
  review_status         text not null default 'pending'
                        check (review_status in ('pending', 'approved', 'rejected', 'auto_released')),
  created_at            timestamptz not null default now()
);

create index second_opinions_student_time_idx
  on public.second_opinions (student_id, created_at desc);

alter table public.second_opinions enable row level security;

create policy second_opinions_of_coach on public.second_opinions
  for select to authenticated
  using (exists (
    select 1 from public.students s
    where s.id = second_opinions.student_id
      and s.coach_id = public.current_coach_id()
  ));

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select on public.second_opinions to authenticated;
  end if;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.second_opinions to service_role;
  end if;
end;
$$;
