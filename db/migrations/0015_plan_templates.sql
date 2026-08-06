/* Templates reutilizáveis para o cadastro manual de dieta e treino no painel. */

create table if not exists public.plan_templates (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = lower(code) and length(code) between 3 and 80),
  kind plan_kind not null,
  title text not null check (length(title) between 1 and 120),
  content jsonb not null,
  target_kcal integer check (target_kcal is null or target_kcal between 800 and 6000),
  target_protein_g integer check (target_protein_g is null or target_protein_g between 0 and 500),
  target_carbs_g integer check (target_carbs_g is null or target_carbs_g between 0 and 1000),
  target_fat_g integer check (target_fat_g is null or target_fat_g between 0 and 400),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.plan_templates enable row level security;

insert into public.plan_templates
  (code, kind, title, content, target_kcal, target_protein_g, target_carbs_g, target_fat_g)
values
  (
    'dieta-teste-equilibrada',
    'diet',
    'Dieta teste — equilíbrio e rotina',
    '{
      "meals": [
        {"name":"Café da manhã","time":"07:00","items":[{"food":"Ovos mexidos","qty":2,"unit":"unidades","kcal":180,"p":14,"c":1,"f":12},{"food":"Aveia","qty":40,"unit":"g","kcal":150,"p":5,"c":27,"f":3},{"food":"Banana","qty":1,"unit":"unidade","kcal":90,"p":1,"c":23,"f":0}]},
        {"name":"Almoço","time":"12:30","items":[{"food":"Arroz integral","qty":120,"unit":"g cozido","kcal":150,"p":3,"c":31,"f":1},{"food":"Feijão","qty":100,"unit":"g","kcal":75,"p":5,"c":14,"f":1},{"food":"Frango grelhado","qty":150,"unit":"g","kcal":250,"p":46,"c":0,"f":6},{"food":"Salada variada","qty":1,"unit":"porção","kcal":50,"p":2,"c":8,"f":1}]},
        {"name":"Lanche da tarde","time":"16:00","items":[{"food":"Iogurte natural","qty":1,"unit":"pote","kcal":120,"p":8,"c":12,"f":4},{"food":"Castanhas","qty":20,"unit":"g","kcal":120,"p":4,"c":4,"f":10}]},
        {"name":"Jantar","time":"20:00","items":[{"food":"Batata-doce","qty":150,"unit":"g","kcal":135,"p":2,"c":31,"f":0},{"food":"Peixe assado","qty":150,"unit":"g","kcal":220,"p":35,"c":0,"f":9},{"food":"Legumes no vapor","qty":1,"unit":"porção","kcal":80,"p":4,"c":14,"f":1}]}
      ],
      "notes":"Beba água ao longo do dia. Ajuste por preferências, alergias e orientação profissional."
    }'::jsonb,
    1550, 120, 170, 50
  ),
  (
    'treino-teste-full-body',
    'workout',
    'Treino teste — full body 3x por semana',
    '{
      "sessions": [
        {"day":"Treino A — Segunda","focus":"Full body e base de força","exercises":[{"name":"Agachamento goblet","sets":3,"reps":"10-12","rest_s":90,"notes":"Manter joelhos alinhados e amplitude confortável."},{"name":"Supino com halteres","sets":3,"reps":"10-12","rest_s":90,"notes":"Controlar a descida."},{"name":"Remada unilateral","sets":3,"reps":"10-12 por lado","rest_s":75,"notes":"Coluna neutra."},{"name":"Prancha","sets":3,"reps":"30-45 s","rest_s":60,"notes":"Sem compensar a lombar."}]},
        {"day":"Treino B — Quarta","focus":"Full body e estabilidade","exercises":[{"name":"Levantamento terra romeno","sets":3,"reps":"8-10","rest_s":120,"notes":"Quadril para trás, costas neutras."},{"name":"Desenvolvimento com halteres","sets":3,"reps":"10-12","rest_s":90,"notes":"Não forçar amplitude dolorosa."},{"name":"Puxada na frente","sets":3,"reps":"10-12","rest_s":90,"notes":"Puxar até a parte alta do peito."},{"name":"Dead bug","sets":3,"reps":"8-10 por lado","rest_s":60,"notes":"Movimento lento."}]},
        {"day":"Treino C — Sexta","focus":"Full body e condicionamento","exercises":[{"name":"Avanço alternado","sets":3,"reps":"10 por lado","rest_s":90,"notes":"Usar apoio se necessário."},{"name":"Elevação pélvica","sets":3,"reps":"12-15","rest_s":75,"notes":"Pausa de 1 segundo no topo."},{"name":"Remada baixa","sets":3,"reps":"10-12","rest_s":90,"notes":"Escápulas para trás."},{"name":"Caminhada leve","sets":1,"reps":"15-20 min","rest_s":0,"notes":"Ritmo conversável."}]}
      ],
      "notes":"Realizar aquecimento e interromper se houver dor aguda, tontura ou falta de ar fora do esperado. Ajuste cargas com o profissional."
    }'::jsonb,
    null, null, null, null
  )
on conflict (code) do update set
  kind = excluded.kind,
  title = excluded.title,
  content = excluded.content,
  target_kcal = excluded.target_kcal,
  target_protein_g = excluded.target_protein_g,
  target_carbs_g = excluded.target_carbs_g,
  target_fat_g = excluded.target_fat_g,
  active = true,
  updated_at = now();

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.plan_templates to service_role;
  end if;
end;
$$;
