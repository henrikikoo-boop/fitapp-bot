-- 0039: teto rígido de meal_photos do Plus deixa de ser 90 e passa a ser
-- generoso o bastante para nunca bloquear o registro na prática
-- (cadia-execution-plan.md §3.2/§3.7 — "nunca bloquear o ato de registrar").
-- Acima de 150 análises completas no mês (80% = 120, ver
-- billing/photo-soft-cap.ts), a aplicação já troca para o modelo econômico
-- por conta própria — este teto aqui é só a rede de segurança contra abuso,
-- bem acima do uso realista even de power users (~240/mês, seção 3.2).

update public.billing_plan_quotas q
set limit_units = 300
from public.billing_plans p
where q.plan_id = p.id and p.code = 'student_full' and q.quota_key = 'meal_photos' and q.bucket = 'monthly';
