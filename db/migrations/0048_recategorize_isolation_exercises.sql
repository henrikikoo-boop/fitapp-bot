-- Etapa 5: corrige a categorização dos exercícios de isolamento que
-- entraram como 'core' na seed 0046 (erro de curadoria, não de schema —
-- ver 0047 para o valor de enum novo). Nenhum dado além do
-- movement_pattern muda; music_groups/instructions continuam corretos.
update public.exercises
set movement_pattern = 'isolation'
where source_code = 'fitapp-core'
  and external_code in (
    'barbell-curl', 'dumbbell-curl', 'hammer-curl', 'triceps-pushdown', 'skull-crusher',
    'lateral-raise', 'rear-delt-fly', 'face-pull', 'shrug',
    'leg-extension', 'leg-curl-lying', 'leg-curl-seated',
    'standing-calf-raise', 'seated-calf-raise', 'hip-abduction', 'hip-adduction'
  );
