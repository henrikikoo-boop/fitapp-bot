-- 0032: cache por hash de mídia em foto de refeição (cache.md §4.1,
-- cadia-execution-plan.md Sprint 7). A mesma foto reenviada (retry de rede,
-- usuário reenviando por engano) não deve gerar nova chamada de IA nem
-- cobrar cota de novo.

alter table public.meal_photos add column if not exists media_hash text;

create index if not exists meal_photos_student_hash_idx
  on public.meal_photos (student_id, media_hash);
