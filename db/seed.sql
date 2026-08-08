-- =============================================================================
-- Dados iniciais
--
-- Os stripe_price_id ficam nulos de propósito: são criados no painel da Stripe
-- e preenchidos depois. Um price_id inventado faria o checkout falhar em
-- produção com um erro difícil de rastrear.
-- =============================================================================

insert into products (code, name, description, amount_cents, currency, interval, grants_profile, active)
values
  ('student_basic', 'Assistente Fitness Básico',
   'Registro de peso e medidas, anamnese, check-in e consulta de dieta e treino.',
   2990, 'brl', 'month', 'basic', true),

  ('student_ai', 'Assistente com IA',
   'Tudo do básico, mais sugestões de dieta e treino geradas por IA a partir da anamnese.',
   4990, 'brl', 'month', 'ai', true)
on conflict (code) do update
  set name = excluded.name,
      description = excluded.description,
      amount_cents = excluded.amount_cents,
      grants_profile = excluded.grants_profile;
