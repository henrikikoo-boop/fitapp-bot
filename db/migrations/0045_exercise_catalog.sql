-- Etapa 5 (PLANO_MELHORIAS_UX_TRACKING.md) / Fase 1 do PLANO_CATALOGO_EXERCICIOS.md:
-- catálogo de exercícios — banco + estrutura. Hoje exercícios são objetos
-- JSONB livres em plans.content ({name, sets, reps, rest_s, notes}), sem id,
-- músculo, equipamento ou mídia. Este catálogo é o que permite a geração de
-- treino da IA ficar ancorada no banco (Fase 4) em vez de inventar
-- exercícios livremente, e é pré-requisito pro registro de treino por série
-- no bot (Etapa 7) referenciar exercício de verdade, não índice posicional.

create type public.exercise_movement_pattern as enum (
  'squat', 'hinge', 'horizontal_push', 'vertical_push', 'horizontal_pull',
  'vertical_pull', 'lunge', 'carry', 'core', 'cardio', 'mobility'
);

create type public.exercise_difficulty as enum ('beginner', 'intermediate', 'advanced');

create type public.exercise_muscle_role as enum ('primary', 'secondary');

create type public.exercise_media_type as enum ('image', 'video');

-- Acompanha a geração automática de imagem pós-MVP (PLANO_CATALOGO_EXERCICIOS.md
-- §5) — 'none' é o estado de todo exercício até essa fase existir.
create type public.exercise_image_status as enum ('none', 'pending', 'ready', 'error');

create table public.muscle_groups (
  code   text primary key,
  name   text not null,
  region text not null
);

create table public.exercise_sources (
  code       text primary key,
  name       text not null,
  license    text not null,
  url        text,
  version    text,
  created_at timestamptz not null default now()
);

create table public.exercises (
  id                       uuid primary key default gen_random_uuid(),
  source_code              text not null references public.exercise_sources(code),
  external_code            text not null,
  name                     text not null,
  name_normalized          text not null,
  aliases                  text[] not null default '{}',
  movement_pattern         public.exercise_movement_pattern not null,
  equipment                text[] not null default '{}',
  difficulty               public.exercise_difficulty not null default 'beginner',
  unilateral               boolean not null default false,
  compound                 boolean not null default false,
  contraindication_tags    text[] not null default '{}',
  technique_requirements   text[] not null default '{}',
  instructions             text not null,
  alternatives             text[] not null default '{}',
  image_url                text,
  image_status             public.exercise_image_status not null default 'none',
  video_url                text,
  created_at               timestamptz not null default now(),
  unique (source_code, external_code)
);

create index exercises_name_normalized_idx on public.exercises (name_normalized);
create index exercises_movement_pattern_idx on public.exercises (movement_pattern);

create table public.exercise_muscles (
  exercise_id     uuid not null references public.exercises(id) on delete cascade,
  muscle_group_id text not null references public.muscle_groups(code),
  role            public.exercise_muscle_role not null,
  primary key (exercise_id, muscle_group_id, role)
);

-- No máximo um músculo primário por exercício — a IA (Fase 4) usa isso pra
-- escolher candidatos por grupo-alvo sem ambiguidade.
create unique index exercise_muscles_one_primary_idx
  on public.exercise_muscles (exercise_id)
  where role = 'primary';

create table public.exercise_media (
  id                          uuid primary key default gen_random_uuid(),
  exercise_id                 uuid not null references public.exercises(id) on delete cascade,
  media_type                  public.exercise_media_type not null,
  url                         text not null,
  license_type                text not null,
  source_attribution          text,
  attribution_required        boolean not null default false,
  approved_for_commercial_use boolean not null default false,
  source_url                  text,
  created_at                  timestamptz not null default now()
);

create index exercise_media_exercise_idx on public.exercise_media (exercise_id);

-- Atribuição futura de série a exercício nomeado do catálogo (Etapa 7) — hoje
-- `workout_sets.exercise_index` é só posição dentro do plano do dia. Nullable
-- porque séries já existentes (se houver) não têm como retroagir pro
-- catálogo; a RPC de escrita (`apply_student_workout_operation`, 0017)
-- continua resolvendo por índice no TypeScript, não muda aqui.
alter table public.workout_sets
  add column if not exists exercise_id uuid references public.exercises(id);

alter table public.muscle_groups enable row level security;
alter table public.exercise_sources enable row level security;
alter table public.exercises enable row level security;
alter table public.exercise_muscles enable row level security;
alter table public.exercise_media enable row level security;

-- Seed dos catálogos de apoio (grupos musculares + fonte fitapp-core).
insert into public.muscle_groups (code, name, region) values
  ('chest', 'Peito', 'upper_body'),
  ('lats', 'Dorsal', 'upper_body'),
  ('upper_back', 'Costas superior/trapézio', 'upper_body'),
  ('shoulders', 'Deltoide', 'upper_body'),
  ('biceps', 'Bíceps', 'upper_body'),
  ('triceps', 'Tríceps', 'upper_body'),
  ('forearms', 'Antebraço', 'upper_body'),
  ('abs', 'Abdômen', 'core'),
  ('lower_back', 'Lombar', 'core'),
  ('glutes', 'Glúteos', 'lower_body'),
  ('quads', 'Quadríceps', 'lower_body'),
  ('hamstrings', 'Isquiotibiais', 'lower_body'),
  ('adductors', 'Adutores', 'lower_body'),
  ('calves', 'Panturrilha', 'lower_body'),
  ('full_body', 'Corpo inteiro', 'full_body')
on conflict (code) do nothing;

insert into public.exercise_sources (code, name, license, url, version) values
  ('fitapp-core', 'Curadoria interna Cadia', 'proprietary', null, '2026-08-07')
on conflict (code) do nothing;
