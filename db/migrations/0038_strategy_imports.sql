-- 0038: importação de estratégia existente (cadia-refactor.md §6,
-- cadia-execution-plan.md Fase 6/Sprints 20-21). Texto, PDF ou imagem de um
-- plano que o aluno já segue — nunca ativa sozinha: sempre extração →
-- interpretação apresentada → revisão e confirmação do aluno → só então vira
-- `plans` (source = 'imported_professional' | 'imported_other').

create table if not exists public.strategy_imports (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  source_kind text not null check (source_kind in ('text', 'image', 'pdf')),
  status text not null default 'pending' check (status in (
    'pending', 'extracting', 'ready_for_review', 'confirmed', 'rejected', 'failed'
  )),
  raw_text text,
  source_photo_path text,
  source_pdf_path text,
  extracted_draft jsonb,
  extraction_error text,
  ai_generation_id uuid references public.ai_generations (id) on delete set null,
  plan_id uuid references public.plans (id) on delete set null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists strategy_imports_student_idx on public.strategy_imports (student_id, created_at desc);

alter table public.strategy_imports enable row level security;
