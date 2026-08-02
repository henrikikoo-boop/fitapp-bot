-- Medidas corporais laterais e avaliação de composição corporal.
-- A migração é aditiva: as colunas antigas arm_cm/thigh_cm permanecem para
-- preservar registros existentes que não informavam o lado da medida.

alter table public.measurements
  add column if not exists arm_left_relaxed_cm numeric(5,1)
    check (arm_left_relaxed_cm between 10 and 100),
  add column if not exists arm_right_relaxed_cm numeric(5,1)
    check (arm_right_relaxed_cm between 10 and 100),
  add column if not exists arm_left_contracted_cm numeric(5,1)
    check (arm_left_contracted_cm between 10 and 100),
  add column if not exists arm_right_contracted_cm numeric(5,1)
    check (arm_right_contracted_cm between 10 and 100),
  add column if not exists thigh_left_cm numeric(5,1)
    check (thigh_left_cm between 20 and 150),
  add column if not exists thigh_right_cm numeric(5,1)
    check (thigh_right_cm between 20 and 150),
  add column if not exists forearm_left_cm numeric(5,1)
    check (forearm_left_cm between 10 and 100),
  add column if not exists forearm_right_cm numeric(5,1)
    check (forearm_right_cm between 10 and 100);

comment on column public.measurements.thigh_left_cm is
  'Circunferência do quadríceps/coxa esquerdo; o nome da interface é quadríceps.';
comment on column public.measurements.thigh_right_cm is
  'Circunferência do quadríceps/coxa direito; o nome da interface é quadríceps.';

-- Uma linha representa uma coleta completa dos sete pontos de Pollock.
-- O resultado calculado é armazenado junto com a entrada para manter a
-- auditoria mesmo se idade, sexo ou fórmula do aluno mudarem no futuro.
create table public.skinfold_assessments (
  id                       uuid primary key default gen_random_uuid(),
  student_id               uuid not null references public.students (id) on delete cascade,
  measurement_id           uuid references public.measurements (id) on delete set null,
  measured_at              timestamptz not null default now(),
  chest_mm                 numeric(5,1) not null check (chest_mm between 1 and 100),
  midaxillary_mm           numeric(5,1) not null check (midaxillary_mm between 1 and 100),
  triceps_mm               numeric(5,1) not null check (triceps_mm between 1 and 100),
  subscapular_mm           numeric(5,1) not null check (subscapular_mm between 1 and 100),
  abdominal_mm             numeric(5,1) not null check (abdominal_mm between 1 and 100),
  suprailiac_mm            numeric(5,1) not null check (suprailiac_mm between 1 and 100),
  thigh_mm                 numeric(5,1) not null check (thigh_mm between 1 and 100),
  sum7_mm                  numeric(6,1) not null check (sum7_mm between 7 and 700),
  age_years                smallint check (age_years between 10 and 100),
  sex                      biological_sex,
  body_density             numeric(7,5) check (body_density > 0),
  estimated_body_fat_pct   numeric(4,1) check (estimated_body_fat_pct between 1 and 70),
  formula_version          text not null default 'jackson_pollock_7_siri',
  notes                    text,
  source                   author_kind not null default 'student',
  created_at               timestamptz not null default now(),
  unique (measurement_id)
);

create index skinfold_assessments_student_time_idx
  on public.skinfold_assessments (student_id, measured_at desc);

alter table public.skinfold_assessments enable row level security;

create policy skinfold_assessments_of_coach on public.skinfold_assessments
  for select to authenticated
  using (exists (
    select 1 from public.students s
    where s.id = skinfold_assessments.student_id
      and s.coach_id = public.current_coach_id()
  ));

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select on public.skinfold_assessments to authenticated;
  end if;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.skinfold_assessments to service_role;
  end if;
end;
$$;
