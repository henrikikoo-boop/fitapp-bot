-- 0031: infraestrutura de composição de alimentos (Sprint 7 do
-- cadia-execution-plan.md, seção 4 — ferramenta determinística para a IA
-- ancorar a estimativa de calorias/macros em dado real em vez de puro
-- palpite visual).
--
-- IMPORTANTE: esta migration cria a estrutura e registra a fonte (TBCA), mas
-- NÃO popula `food_composition_items` com dados nutricionais — isso exige o
-- arquivo real da TBCA/USP (https://www.tbca.net.br), não pode ser
-- preenchido de memória num produto que lida com saúde. Até o import
-- acontecer, `lookupFoodComposition` sempre devolve vazio e o pipeline de
-- análise de refeição continua funcionando exatamente como hoje (estimativa
-- puramente visual, com as faixas de incerteza que já existem).
--
-- Desenho pensado para múltiplas tabelas regionais no futuro (não no MVP):
-- `food_composition_sources` guarda uma linha por fonte/região, e cada item
-- aponta para a fonte de origem — nenhuma tabela nova precisa nascer quando
-- uma segunda região entrar, só uma nova linha em `food_composition_sources`
-- e novos itens apontando para ela.

create table if not exists public.food_composition_sources (
  code text primary key,
  name text not null,
  region text not null,
  version text,
  url text,
  created_at timestamptz not null default now()
);

insert into public.food_composition_sources (code, name, region, url)
values ('tbca', 'Tabela Brasileira de Composição de Alimentos (TBCA/USP)', 'BR', 'https://www.tbca.net.br')
on conflict (code) do nothing;

create table if not exists public.food_composition_items (
  id uuid primary key default gen_random_uuid(),
  source_code text not null references public.food_composition_sources (code) on delete cascade,
  external_code text,
  name text not null,
  name_normalized text not null,
  -- TBCA reporta por 100 g de parte comestível; outras fontes podem diferir.
  portion_basis_g numeric(6,1) not null default 100,
  energy_kcal numeric(7,2),
  protein_g numeric(6,2),
  carbohydrate_g numeric(6,2),
  lipid_g numeric(6,2),
  fiber_g numeric(6,2),
  -- Sódio, cálcio, ferro, vitaminas etc. — flexível de propósito: cada fonte
  -- reporta um conjunto diferente de micronutrientes, e travar isso em
  -- colunas fixas obrigaria uma migration a cada fonte nova.
  micronutrients jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (source_code, external_code)
);

create index if not exists food_composition_items_name_idx
  on public.food_composition_items (name_normalized);
create index if not exists food_composition_items_source_idx
  on public.food_composition_items (source_code);
