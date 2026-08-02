-- Alinha a tabela legada usada pelo checkout do bot ao catálogo de billing.
-- Produtos antigos ficam inativos para preservar subscriptions históricas;
-- novos checkouts passam a usar os mesmos códigos do PLAN_CATALOG.

update public.products
set active = false
where code in ('student_basic', 'student_ai', 'coach_starter', 'coach_pro');

insert into public.products (
  code, name, description, amount_cents, currency, interval, grants_profile, active
)
values
  (
    'student_starter',
    'Aluno Starter',
    'Check-in, peso, medidas, histórico e conteúdo básico.',
    1990, 'brl', 'month', 'basic', true
  ),
  (
    'student_full',
    'Aluno Full',
    'Starter com IA, Whisper e acesso a conteúdo profissional elegível.',
    2990, 'brl', 'month', 'ai', true
  ),
  (
    'professional_starter',
    'Profissional Starter',
    'IA e operação profissional para a carteira inicial.',
    4990, 'brl', 'month', null, true
  ),
  (
    'professional_growth',
    'Profissional Growth',
    'IA, Whisper, painel e operação profissional em crescimento.',
    11990, 'brl', 'month', null, true
  ),
  (
    'professional_top',
    'Profissional TOP',
    'IA, Whisper e capacidades avançadas para operações maiores.',
    18990, 'brl', 'month', null, true
  )
on conflict (code) do update
set name = excluded.name,
    description = excluded.description,
    amount_cents = excluded.amount_cents,
    currency = excluded.currency,
    interval = excluded.interval,
    grants_profile = excluded.grants_profile,
    active = excluded.active;
