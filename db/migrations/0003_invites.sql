-- =============================================================================
-- Códigos de convite
--
-- Resolvem duas ligações que faltavam:
--   1. coach_link      → o coach conecta o próprio chat ao perfil dele
--   2. student_invite  → o aluno entra na carteira de um coach e vira 'coached'
--
-- Sem isto o perfil 'coached' era inalcançável: a restrição no banco exigia
-- coach_id, mas nada no sistema sabia preencher esse campo.
-- =============================================================================

create type invite_kind as enum ('coach_link', 'student_invite');

create table invite_codes (
  id          uuid primary key default gen_random_uuid(),
  -- Código curto, digitável no celular. Gerado sem caracteres ambíguos.
  code        text not null unique,
  kind        invite_kind not null,
  coach_id    uuid not null references coaches (id) on delete cascade,
  -- Preenchido no resgate: quem usou o convite.
  redeemed_by_student_id uuid references students (id) on delete set null,
  expires_at  timestamptz not null,
  redeemed_at timestamptz,
  created_at  timestamptz not null default now()
);

create index invite_codes_coach_idx on invite_codes (coach_id, kind)
  where redeemed_at is null;

-- Busca de resgate: só interessa código ainda não usado.
create index invite_codes_open_idx on invite_codes (code)
  where redeemed_at is null;

alter table invite_codes enable row level security;

create policy invite_codes_of_coach on invite_codes
  for select to authenticated
  using (coach_id = current_coach_id());

create policy invite_codes_insert_by_coach on invite_codes
  for insert to authenticated
  with check (coach_id = current_coach_id());

-- Privilégios da tabela criada aqui. Ficam nesta migração, e não na 0002,
-- porque o GRANT exige que a tabela já exista.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert on invite_codes to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on invite_codes to service_role;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Exclusão de dados do aluno (LGPD)
--
-- As tabelas filhas já têm `on delete cascade`, então apagar a linha de
-- `students` leva junto anamnese, medidas, check-ins, planos e canais.
-- O que não cai por cascata é o histórico financeiro — nota fiscal tem
-- obrigação de guarda própria — então anonimizamos em vez de apagar.
-- -----------------------------------------------------------------------------

create or replace function delete_student_data(p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Desliga o vínculo do pagamento com a pessoa, preservando o valor.
  update payments set student_id = null where student_id = p_student_id;
  update subscriptions set student_id = null where student_id = p_student_id;

  -- Auditoria de IA perde o vínculo pessoal mas mantém o registro técnico.
  update ai_generations set student_id = null where student_id = p_student_id;

  delete from messages where student_id = p_student_id;
  delete from scheduled_jobs where student_id = p_student_id;

  -- Estado de conversa é por canal, não por aluno: limpa pelos canais dele.
  delete from conversation_states cs
   using student_channels sc
   where sc.student_id = p_student_id
     and cs.kind = sc.kind
     and cs.external_id = sc.external_id;

  -- Cascata leva anamneses, measurements, checkins, plans e student_channels.
  delete from students where id = p_student_id;
end;
$$;
