-- =============================================================================
-- FitApp BR — Esquema inicial
-- Postgres 15+ / Supabase
--
-- Convenções:
--   * todo id é uuid v4 gerado no banco
--   * toda tabela tem created_at / updated_at em timestamptz (UTC)
--   * dinheiro em centavos (integer), nunca float
--   * medidas em unidades métricas (kg, cm)
-- =============================================================================

create extension if not exists "pgcrypto";
create extension if not exists "citext";

-- -----------------------------------------------------------------------------
-- Enums
-- -----------------------------------------------------------------------------

-- Perfil do aluno. Define o que o bot libera:
--   basic   → aluno avulso, registro + planos manuais, sem IA
--   ai      → aluno avulso, IA sugere dieta/treino a partir da anamnese
--   coached → aluno de um professor: só visualiza prescrições e faz check-in
create type student_profile as enum ('basic', 'ai', 'coached');

create type student_status as enum ('pending_anamnesis', 'active', 'paused', 'churned');

create type channel_kind as enum ('telegram', 'whatsapp');

create type biological_sex as enum ('female', 'male', 'other');

create type activity_level as enum (
  'sedentary',      -- pouco ou nenhum exercício
  'light',          -- 1-3x/semana
  'moderate',       -- 3-5x/semana
  'high',           -- 6-7x/semana
  'athlete'         -- 2x/dia ou trabalho físico pesado
);

create type goal_kind as enum ('fat_loss', 'muscle_gain', 'maintenance', 'health', 'performance');

create type plan_kind as enum ('diet', 'workout');

-- Ciclo de vida de um plano. Um plano gerado por IA NUNCA entra em 'active'
-- direto: passa por 'pending_review' até um profissional aprovar, ou — no caso
-- do aluno avulso com IA — até o próprio aluno aceitar os disclaimers.
create type plan_status as enum ('draft', 'pending_review', 'active', 'archived');

create type author_kind as enum ('coach', 'ai', 'student', 'system');

create type checkin_kind as enum ('daily', 'weekly');

create type subscription_status as enum (
  'trialing', 'active', 'past_due', 'canceled', 'incomplete', 'unpaid'
);

create type ai_review_status as enum ('pending', 'approved', 'rejected', 'auto_released');

-- -----------------------------------------------------------------------------
-- Coaches (nutricionistas, personal trainers, coaches em geral)
-- -----------------------------------------------------------------------------

create table coaches (
  id                uuid primary key default gen_random_uuid(),
  -- espelha auth.users.id do Supabase; nullable enquanto o convite não é aceito
  auth_user_id      uuid unique,
  full_name         text        not null,
  email             citext      not null unique,
  phone             text,
  -- CRN para nutricionista, CREF para personal. Aparece nos planos impressos
  -- e é o que sustenta a responsabilidade técnica sobre a prescrição.
  professional_reg  text,
  profession        text,
  timezone          text        not null default 'America/Sao_Paulo',
  locale            text        not null default 'pt-BR',
  -- limite de alunos ativos conforme o plano contratado pelo coach
  seat_limit        integer     not null default 25 check (seat_limit > 0),
  stripe_customer_id text       unique,
  onboarded_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index coaches_auth_user_idx on coaches (auth_user_id) where auth_user_id is not null;

-- -----------------------------------------------------------------------------
-- Alunos
-- -----------------------------------------------------------------------------

create table students (
  id              uuid primary key default gen_random_uuid(),
  -- null = aluno avulso (sem professor). Preenchido = aluno de um coach.
  coach_id        uuid references coaches (id) on delete set null,
  profile         student_profile not null,
  status          student_status  not null default 'pending_anamnesis',
  full_name       text,
  email           citext,
  birth_date      date,
  sex             biological_sex,
  height_cm       numeric(5,1) check (height_cm between 80 and 260),
  timezone        text not null default 'America/Sao_Paulo',
  locale          text not null default 'pt-BR',
  -- aceite dos termos e do disclaimer de saúde: sem isto a IA fica bloqueada
  terms_accepted_at        timestamptz,
  health_disclaimer_ack_at timestamptz,
  invited_by_coach_at      timestamptz,
  last_seen_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  -- Invariante central do produto: aluno 'coached' precisa de professor,
  -- aluno avulso (basic/ai) não pode ter um. Isso impede que o bot libere
  -- edição de plano para quem está sob prescrição de um profissional.
  constraint students_profile_coach_consistency check (
    (profile = 'coached' and coach_id is not null)
    or (profile in ('basic', 'ai') and coach_id is null)
  )
);

create index students_coach_idx  on students (coach_id) where coach_id is not null;
create index students_status_idx on students (status);

-- -----------------------------------------------------------------------------
-- Canais (Telegram / WhatsApp)
--
-- Um aluno pode falar com o bot pelos dois canais. A identidade externa
-- (telegram user id, telefone E.164) é única por canal.
-- -----------------------------------------------------------------------------

create table student_channels (
  id             uuid primary key default gen_random_uuid(),
  student_id     uuid not null references students (id) on delete cascade,
  kind           channel_kind not null,
  -- telegram: user id numérico como texto | whatsapp: E.164 sem '+'
  external_id    text not null,
  display_name   text,
  is_primary     boolean not null default true,
  -- janela de 24h da Meta: fora dela só template aprovado pode ser enviado
  last_inbound_at timestamptz,
  blocked_at     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (kind, external_id)
);

create index student_channels_student_idx on student_channels (student_id);

-- Idem para o coach, que também opera pelo bot.
create table coach_channels (
  id             uuid primary key default gen_random_uuid(),
  coach_id       uuid not null references coaches (id) on delete cascade,
  kind           channel_kind not null,
  external_id    text not null,
  display_name   text,
  last_inbound_at timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (kind, external_id)
);

-- -----------------------------------------------------------------------------
-- Estado de conversa do bot (máquina de estados por canal)
-- -----------------------------------------------------------------------------

create table conversation_states (
  id           uuid primary key default gen_random_uuid(),
  kind         channel_kind not null,
  external_id  text not null,
  -- ex: 'anamnesis.q_activity_level', 'measure.await_weight', 'idle'
  step         text not null default 'idle',
  -- respostas parciais do fluxo em andamento
  draft        jsonb not null default '{}'::jsonb,
  expires_at   timestamptz,
  updated_at   timestamptz not null default now(),
  unique (kind, external_id)
);

-- -----------------------------------------------------------------------------
-- Anamnese
--
-- É a base de tudo: sem anamnese completa a IA não gera plano. Guardamos as
-- respostas cruas em jsonb (o questionário evolui) e promovemos a colunas
-- os campos que alimentam cálculo de TMB/macros e as travas de segurança.
-- -----------------------------------------------------------------------------

create table anamneses (
  id               uuid primary key default gen_random_uuid(),
  student_id       uuid not null references students (id) on delete cascade,
  version          integer not null default 1,
  -- respostas completas do questionário, chave = id da pergunta
  answers          jsonb not null default '{}'::jsonb,

  weight_kg        numeric(5,2) check (weight_kg between 25 and 400),
  activity_level   activity_level,
  goal             goal_kind,
  training_days_per_week smallint check (training_days_per_week between 0 and 7),

  -- Sinalizadores de segurança. Qualquer um verdadeiro → IA não prescreve
  -- sozinha; o fluxo exige encaminhamento a profissional.
  has_chronic_condition   boolean not null default false,
  chronic_conditions      text[]  not null default '{}',
  takes_medication        boolean not null default false,
  medications             text[]  not null default '{}',
  food_allergies          text[]  not null default '{}',
  dietary_restrictions    text[]  not null default '{}',
  injuries                text[]  not null default '{}',
  is_pregnant_or_breastfeeding boolean not null default false,
  has_eating_disorder_history  boolean not null default false,

  completed_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (student_id, version)
);

create index anamneses_student_idx on anamneses (student_id, version desc);

-- -----------------------------------------------------------------------------
-- Medidas corporais
-- -----------------------------------------------------------------------------

create table measurements (
  id             uuid primary key default gen_random_uuid(),
  student_id     uuid not null references students (id) on delete cascade,
  measured_at    timestamptz not null default now(),
  weight_kg      numeric(5,2) check (weight_kg between 25 and 400),
  body_fat_pct   numeric(4,1) check (body_fat_pct between 1 and 70),
  waist_cm       numeric(5,1),
  hip_cm         numeric(5,1),
  chest_cm       numeric(5,1),
  arm_cm         numeric(5,1),
  thigh_cm       numeric(5,1),
  calf_cm        numeric(5,1),
  neck_cm        numeric(5,1),
  notes          text,
  -- fotos de progresso ficam em bucket privado do Supabase Storage
  photo_paths    text[] not null default '{}',
  source         author_kind not null default 'student',
  created_at     timestamptz not null default now()
);

create index measurements_student_time_idx on measurements (student_id, measured_at desc);

-- -----------------------------------------------------------------------------
-- Planos (dieta e treino)
--
-- Um plano é um documento versionado. O conteúdo estruturado vive em `content`
-- (jsonb) porque o formato de refeição/treino muda com frequência e não vale
-- pagar uma migração a cada ajuste. As colunas de fora são o que precisamos
-- filtrar, ordenar e auditar.
-- -----------------------------------------------------------------------------

create table plans (
  id             uuid primary key default gen_random_uuid(),
  student_id     uuid not null references students (id) on delete cascade,
  kind           plan_kind   not null,
  status         plan_status not null default 'draft',
  version        integer     not null default 1,
  title          text        not null,
  -- diet:    { meals: [{ name, time, items: [{ food, qty, unit, kcal, p, c, f }] }] }
  -- workout: { sessions: [{ day, focus, exercises: [{ name, sets, reps, rest_s, notes }] }] }
  content        jsonb       not null default '{}'::jsonb,

  -- alvos calculados (dieta); nulos em treino
  target_kcal    integer check (target_kcal between 800 and 6000),
  target_protein_g integer,
  target_carbs_g   integer,
  target_fat_g     integer,

  created_by     author_kind not null,
  created_by_coach_id uuid references coaches (id) on delete set null,
  -- quando veio de IA, aponta para o registro de auditoria da geração
  ai_generation_id uuid,
  approved_by_coach_id uuid references coaches (id) on delete set null,
  approved_at    timestamptz,
  starts_on      date,
  ends_on        date,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  -- Trava de responsabilidade: plano ativo criado por IA precisa de aprovação
  -- registrada (coach) OU do aceite explícito do aluno avulso, que a aplicação
  -- grava como 'auto_released' em ai_generations. Sem um dos dois, não ativa.
  constraint plans_ai_requires_release check (
    status <> 'active' or created_by <> 'ai' or ai_generation_id is not null
  )
);

create index plans_student_kind_idx on plans (student_id, kind, status);
-- No máximo um plano ativo por tipo e por aluno.
create unique index plans_one_active_per_kind on plans (student_id, kind)
  where status = 'active';

-- -----------------------------------------------------------------------------
-- Check-ins
-- -----------------------------------------------------------------------------

create table checkins (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid not null references students (id) on delete cascade,
  kind            checkin_kind not null default 'daily',
  -- dia de referência no fuso do aluno, não do servidor
  reference_date  date not null,
  diet_adherence_pct    smallint check (diet_adherence_pct between 0 and 100),
  workout_completed     boolean,
  weight_kg       numeric(5,2) check (weight_kg between 25 and 400),
  sleep_hours     numeric(3,1) check (sleep_hours between 0 and 24),
  water_liters    numeric(3,1) check (water_liters between 0 and 15),
  energy_level    smallint check (energy_level between 1 and 5),
  mood            smallint check (mood between 1 and 5),
  notes           text,
  photo_paths     text[] not null default '{}',
  created_at      timestamptz not null default now(),
  unique (student_id, kind, reference_date)
);

create index checkins_student_date_idx on checkins (student_id, reference_date desc);

-- -----------------------------------------------------------------------------
-- Auditoria de IA
--
-- Toda chamada ao modelo é registrada: prompt, resposta, custo e o que foi
-- feito com ela. É o que permite responder "por que a IA sugeriu isso?" meses
-- depois — e é exigência prática quando o output toca saúde.
-- -----------------------------------------------------------------------------

create table ai_generations (
  id             uuid primary key default gen_random_uuid(),
  student_id     uuid references students (id) on delete set null,
  coach_id       uuid references coaches (id) on delete set null,
  purpose        text not null,          -- 'diet_plan' | 'workout_plan' | 'progress_summary'
  model          text not null,
  provider       text not null default 'openrouter',
  system_prompt  text,
  user_prompt    text,
  raw_response   jsonb,
  -- motivos de bloqueio disparados pelos guardrails (array vazio = liberado)
  guardrail_flags text[] not null default '{}',
  review_status  ai_review_status not null default 'pending',
  reviewed_by_coach_id uuid references coaches (id) on delete set null,
  reviewed_at    timestamptz,
  prompt_tokens  integer,
  completion_tokens integer,
  cost_usd_micros bigint,                -- custo em milionésimos de dólar
  latency_ms     integer,
  created_at     timestamptz not null default now()
);

create index ai_generations_student_idx on ai_generations (student_id, created_at desc);
create index ai_generations_review_idx  on ai_generations (review_status)
  where review_status = 'pending';

alter table plans
  add constraint plans_ai_generation_fk
  foreign key (ai_generation_id) references ai_generations (id) on delete set null;

-- -----------------------------------------------------------------------------
-- Assinaturas e pagamentos (Stripe)
-- -----------------------------------------------------------------------------

create table products (
  id             uuid primary key default gen_random_uuid(),
  code           text not null unique,   -- 'student_basic' | 'student_ai' | 'coach_pro'
  name           text not null,
  description    text,
  stripe_price_id text unique,
  amount_cents   integer not null check (amount_cents >= 0),
  currency       text not null default 'brl',
  interval       text not null default 'month',
  -- perfil liberado ao assinar; null para produtos de coach
  grants_profile student_profile,
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);

create table subscriptions (
  id             uuid primary key default gen_random_uuid(),
  -- exatamente um dos dois é preenchido
  student_id     uuid references students (id) on delete cascade,
  coach_id       uuid references coaches (id) on delete cascade,
  product_id     uuid references products (id) on delete set null,
  status         subscription_status not null,
  stripe_customer_id     text,
  stripe_subscription_id text unique,
  current_period_start timestamptz,
  current_period_end   timestamptz,
  cancel_at_period_end boolean not null default false,
  canceled_at    timestamptz,
  trial_ends_at  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint subscriptions_one_owner check (
    (student_id is not null) <> (coach_id is not null)
  )
);

create index subscriptions_student_idx on subscriptions (student_id) where student_id is not null;
create index subscriptions_coach_idx   on subscriptions (coach_id)   where coach_id is not null;
create index subscriptions_active_idx  on subscriptions (status, current_period_end);

create table payments (
  id             uuid primary key default gen_random_uuid(),
  subscription_id uuid references subscriptions (id) on delete set null,
  coach_id       uuid references coaches (id) on delete set null,
  student_id     uuid references students (id) on delete set null,
  stripe_invoice_id       text unique,
  stripe_payment_intent_id text,
  amount_cents   integer not null,
  -- taxa da plataforma retida (se houver split); alimenta o painel financeiro
  fee_cents      integer not null default 0,
  currency       text not null default 'brl',
  status         text not null,          -- 'paid' | 'open' | 'void' | 'refunded' | 'failed'
  paid_at        timestamptz,
  invoice_url    text,
  created_at     timestamptz not null default now()
);

create index payments_coach_paid_idx on payments (coach_id, paid_at desc);

-- Log bruto de eventos do Stripe. Chave única = idempotência: o mesmo evento
-- reenviado pela Stripe não é processado duas vezes.
create table stripe_events (
  id            text primary key,        -- evt_...
  type          text not null,
  payload       jsonb not null,
  processed_at  timestamptz,
  error         text,
  received_at   timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Log de mensagens (suporte, auditoria e janela de 24h do WhatsApp)
-- -----------------------------------------------------------------------------

create table messages (
  id             uuid primary key default gen_random_uuid(),
  kind           channel_kind not null,
  external_id    text not null,
  student_id     uuid references students (id) on delete set null,
  coach_id       uuid references coaches (id) on delete set null,
  direction      text not null check (direction in ('in', 'out')),
  body           text,
  payload        jsonb,
  provider_message_id text,
  created_at     timestamptz not null default now()
);

create index messages_channel_time_idx on messages (kind, external_id, created_at desc);

-- Fila de lembretes (check-in diário, cobrança, retomada de anamnese).
create table scheduled_jobs (
  id             uuid primary key default gen_random_uuid(),
  job_type       text not null,
  student_id     uuid references students (id) on delete cascade,
  coach_id       uuid references coaches (id) on delete cascade,
  run_at         timestamptz not null,
  payload        jsonb not null default '{}'::jsonb,
  attempts       smallint not null default 0,
  locked_at      timestamptz,
  completed_at   timestamptz,
  last_error     text,
  created_at     timestamptz not null default now()
);

create index scheduled_jobs_due_idx on scheduled_jobs (run_at)
  where completed_at is null;

-- -----------------------------------------------------------------------------
-- updated_at automático
-- -----------------------------------------------------------------------------

create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'coaches', 'students', 'student_channels', 'coach_channels',
    'anamneses', 'plans', 'subscriptions'
  ] loop
    execute format(
      'create trigger %I_set_updated_at before update on %I
       for each row execute function set_updated_at()', t, t);
  end loop;
end;
$$;
