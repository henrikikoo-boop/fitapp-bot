-- 0033: base da Admin API (Sprint 9 do cadia-execution-plan.md). Mínima de
-- propósito: autenticação por token opaco (sem sessão de navegador ainda),
-- dois papéis (operations, super_admin), e auditoria desde o primeiro
-- endpoint mutável. Cresce para o RBAC completo de cadia-refactor.md §10
-- quando o painel de verdade existir — por enquanto só o necessário para o
-- painel nunca precisar falar direto com o banco.

create table if not exists public.admin_users (
  id uuid primary key default gen_random_uuid(),
  email public.citext not null unique,
  full_name text not null,
  role text not null check (role in ('operations', 'super_admin')),
  -- Nunca o token em claro — só o hash. O token de verdade só existe no
  -- momento da criação (scripts/create-admin.mjs), impresso uma vez.
  token_hash text not null unique,
  active boolean not null default true,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null references public.admin_users (id) on delete restrict,
  action text not null,
  target_type text not null,
  target_id text,
  reason text,
  before jsonb,
  after jsonb,
  ip_address text,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_log_admin_idx on public.admin_audit_log (admin_user_id, created_at desc);
create index if not exists admin_audit_log_target_idx on public.admin_audit_log (target_type, target_id);
