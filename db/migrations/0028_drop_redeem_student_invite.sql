-- 0028: remove a função redeem_student_invite.
--
-- Referenciava invite_codes%rowtype e a lógica de vaga/coach_seat_limit de
-- coaches — a 0026 já removeu invite_codes e students.coach_id, deixando
-- esta função quebrada (erro em runtime se chamada). O único chamador
-- (POST /invites/:code/redeem em api/student.ts) foi removido no mesmo
-- commit: sem coach, não existe convite para resgatar.

drop function if exists public.redeem_student_invite(uuid, text, text, text);
