-- 0040: corrige o bug que bloqueava toda geração de IA (segunda opinião,
-- Coach IA, avaliação por foto) para quem já tinha aceitado os termos pelo
-- bot: acceptTerms() nunca gravava data_processing_consent_at, e
-- evaluateAiEligibility (domain/guardrails.ts) exige essa coluna. O código
-- já foi corrigido para novos aceites; isto aqui é só o backfill de quem
-- aceitou antes da correção — "Aceito, vamos lá" sempre cobriu os três
-- consentimentos, o texto de welcome() já deixava isso explícito.

update public.students
set
  data_processing_consent_at = coalesce(data_processing_consent_at, terms_accepted_at),
  privacy_consent_at = coalesce(privacy_consent_at, terms_accepted_at)
where terms_accepted_at is not null
  and (data_processing_consent_at is null or privacy_consent_at is null);
