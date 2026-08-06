-- 0024: análises de refeição por foto (IA com visão).
--
-- Sprint 4 (PLANO_SPRINTS.md): a IA devolve FAIXAS de kcal/macros (nunca
-- precisão falsa), o servidor sanea e persiste aqui. Cota meal_photos =
-- 3 fotos/dia no plano Full. A correção manual do aluno (docs/newfeatures.md,
-- passos 13-14) virá depois e usa a coluna `corrected`.
-- Additive only; migrações anteriores são imutáveis.

create table public.meal_photos (
  id                      uuid primary key default gen_random_uuid(),
  student_id              uuid not null references public.students (id) on delete cascade,
  ai_generation_id        uuid references public.ai_generations (id) on delete set null,
  coach_id                uuid references public.coaches (id) on delete set null,
  photo_path              text not null,
  analyzed_at             timestamptz not null default now(),
  detected_items          jsonb not null default '[]',
  estimated_calories_lo   smallint not null check (estimated_calories_lo >= 0),
  estimated_calories_hi   smallint not null check (estimated_calories_hi >= 0),
  estimated_protein_g_lo  numeric(5,1) not null default 0,
  estimated_protein_g_hi  numeric(5,1) not null default 0,
  estimated_carbs_g_lo    numeric(6,1) not null default 0,
  estimated_carbs_g_hi    numeric(6,1) not null default 0,
  estimated_fat_g_lo      numeric(5,1) not null default 0,
  estimated_fat_g_hi      numeric(5,1) not null default 0,
  uncertainty_reasons     text[] not null default '{}',
  moderation_flags        text[] not null default '{}',
  summary                 text not null,
  guardrail_flags         text[] not null default '{}',
  review_status           text not null default 'pending'
                          check (review_status in ('pending', 'approved', 'rejected', 'auto_released')),
  corrected               boolean not null default false,
  created_at              timestamptz not null default now()
);

create index meal_photos_student_time_idx
  on public.meal_photos (student_id, analyzed_at desc);

alter table public.meal_photos enable row level security;

create policy meal_photos_of_coach on public.meal_photos
  for select to authenticated
  using (exists (
    select 1 from public.students s
    where s.id = meal_photos.student_id
      and s.coach_id = public.current_coach_id()
  ));

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select on public.meal_photos to authenticated;
  end if;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.meal_photos to service_role;
  end if;
end;
$$;
