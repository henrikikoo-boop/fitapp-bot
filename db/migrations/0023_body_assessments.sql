-- 0023: avaliações corporais por foto (IA com visão).
--
-- Uma linha por rodada de avaliação do Sprint 3 (PLANO_SPRINTS.md). A saída
-- da IA é saned no servidor (schemas.ts) antes de chegar aqui; a estimativa
-- visual é dado de apoio, nunca medição clínica — por isso confiança baixa,
-- foto suspeita ou flags de alerta deixam review_status pendente.
-- Additive only; migrações anteriores são imutáveis.

create table public.body_assessments (
  id                        uuid primary key default gen_random_uuid(),
  student_id                uuid not null references public.students (id) on delete cascade,
  ai_generation_id          uuid references public.ai_generations (id) on delete set null,
  coach_id                  uuid references public.coaches (id) on delete set null,
  measured_at               timestamptz not null default now(),
  -- Caminhos das fotos no bucket privado (para auditoria/revisão do coach).
  photo_paths               text[] not null default '{}',
  estimated_body_fat_pct    numeric(4,1) check (estimated_body_fat_pct between 3 and 60),
  confidence                text not null default 'low' check (confidence in ('low', 'medium', 'high')),
  suspicious_photo          boolean not null default false,
  posture_notes             text,
  distribution_notes        text,
  red_flags                 text[] not null default '{}',
  summary                   text not null,
  guardrail_flags           text[] not null default '{}',
  review_status             text not null default 'pending'
                            check (review_status in ('pending', 'approved', 'rejected', 'auto_released')),
  created_at                timestamptz not null default now()
);

create index body_assessments_student_time_idx
  on public.body_assessments (student_id, created_at desc);

alter table public.body_assessments enable row level security;

create policy body_assessments_of_coach on public.body_assessments
  for select to authenticated
  using (exists (
    select 1 from public.students s
    where s.id = body_assessments.student_id
      and s.coach_id = public.current_coach_id()
  ));

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select on public.body_assessments to authenticated;
  end if;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.body_assessments to service_role;
  end if;
end;
$$;
