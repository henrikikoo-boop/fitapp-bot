-- =============================================================================
-- Row Level Security
--
-- Modelo de acesso:
--   * service_role (backend/bots) → ignora RLS, é o único que escreve pelo bot
--   * authenticated (painel web)  → coach vê apenas os próprios alunos
--
-- O bot NUNCA usa a chave anon. Ele fala com o banco pela service key, que
-- só existe dentro do servidor. O painel web usa a sessão do coach, e é aí
-- que estas políticas valem.
-- =============================================================================

alter table coaches            enable row level security;
alter table students           enable row level security;
alter table student_channels   enable row level security;
alter table coach_channels     enable row level security;
alter table anamneses          enable row level security;
alter table measurements       enable row level security;
alter table plans              enable row level security;
alter table checkins           enable row level security;
alter table ai_generations     enable row level security;
alter table subscriptions      enable row level security;
alter table payments           enable row level security;
alter table messages           enable row level security;
alter table conversation_states enable row level security;
alter table scheduled_jobs     enable row level security;
alter table stripe_events      enable row level security;
alter table products           enable row level security;

-- auth.uid() estoura fora de um contexto autenticado; este wrapper devolve null.
-- Fica em `public` de propósito: criar função no schema `auth` do Supabase
-- quebra a cada upgrade gerenciado da plataforma.
create or replace function public.current_auth_uid() returns uuid
language plpgsql stable as $$
begin
  return auth.uid();
exception when others then
  return null;
end;
$$;

-- id do coach logado, derivado do JWT do Supabase
create or replace function current_coach_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from coaches where auth_user_id = public.current_auth_uid()
$$;

-- --- coaches ----------------------------------------------------------------

create policy coaches_self_select on coaches
  for select to authenticated
  using (auth_user_id = public.current_auth_uid());

create policy coaches_self_update on coaches
  for update to authenticated
  using (auth_user_id = public.current_auth_uid())
  with check (auth_user_id = public.current_auth_uid());

-- --- students ---------------------------------------------------------------

create policy students_of_coach on students
  for select to authenticated
  using (coach_id = current_coach_id());

create policy students_insert_by_coach on students
  for insert to authenticated
  with check (coach_id = current_coach_id());

create policy students_update_by_coach on students
  for update to authenticated
  using (coach_id = current_coach_id())
  with check (coach_id = current_coach_id());

-- --- tabelas filhas do aluno ------------------------------------------------
-- Mesma regra para todas: o registro pertence a um aluno do coach logado.

do $$
declare t text;
begin
  foreach t in array array[
    'student_channels', 'anamneses', 'measurements', 'plans', 'checkins'
  ] loop
    execute format($f$
      create policy %1$I_of_coach on %1$I
        for select to authenticated
        using (exists (
          select 1 from students s
          where s.id = %1$I.student_id and s.coach_id = current_coach_id()
        ));
    $f$, t);
  end loop;
end;
$$;

-- Coach edita/cria prescrições apenas dos próprios alunos.
create policy plans_write_by_coach on plans
  for all to authenticated
  using (exists (
    select 1 from students s
    where s.id = plans.student_id and s.coach_id = current_coach_id()
  ))
  with check (exists (
    select 1 from students s
    where s.id = plans.student_id and s.coach_id = current_coach_id()
  ));

-- --- IA ---------------------------------------------------------------------

create policy ai_generations_of_coach on ai_generations
  for select to authenticated
  using (
    coach_id = current_coach_id()
    or exists (
      select 1 from students s
      where s.id = ai_generations.student_id and s.coach_id = current_coach_id()
    )
  );

create policy ai_generations_review_by_coach on ai_generations
  for update to authenticated
  using (exists (
    select 1 from students s
    where s.id = ai_generations.student_id and s.coach_id = current_coach_id()
  ));

-- --- financeiro -------------------------------------------------------------

create policy subscriptions_of_coach on subscriptions
  for select to authenticated
  using (
    coach_id = current_coach_id()
    or exists (
      select 1 from students s
      where s.id = subscriptions.student_id and s.coach_id = current_coach_id()
    )
  );

create policy payments_of_coach on payments
  for select to authenticated
  using (coach_id = current_coach_id());

create policy products_readable on products
  for select to authenticated using (active);

-- --- sem política = sem acesso ----------------------------------------------
-- messages, conversation_states, scheduled_jobs e stripe_events são internos
-- do bot. Ficam com RLS ligada e nenhuma policy: só a service key alcança.

-- -----------------------------------------------------------------------------
-- Privilégios
--
-- RLS filtra linhas; não concede acesso. Sem GRANT, o papel `authenticated`
-- leva "permission denied" antes de qualquer política ser avaliada.
--
-- O Supabase já configura estes grants por padrão, então em produção isto é
-- redundante — mas torna a migração autossuficiente em Postgres puro, e
-- redundante é melhor que dependente de um padrão que pode mudar.
-- -----------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant usage on schema public to authenticated;
    grant select on all tables in schema public to authenticated;

    -- Escrita só onde há política de escrita. O resto é leitura para o painel.
    -- (invite_codes recebe o grant na 0003, onde a tabela é criada.)
    grant insert, update on coaches, students, plans to authenticated;
    grant update on ai_generations to authenticated;

    grant execute on function current_coach_id() to authenticated;
    grant execute on function public.current_auth_uid() to authenticated;
  end if;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema public to service_role;
    grant all on all tables in schema public to service_role;
    grant all on all sequences in schema public to service_role;
  end if;
end;
$$;
