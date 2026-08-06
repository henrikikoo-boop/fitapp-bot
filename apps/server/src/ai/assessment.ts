import { config } from '../config.js';
import { db, unwrap, unwrapMaybe, type Anamnesis, type Student } from '../lib/db.js';
import { DomainError } from '../lib/errors.js';
import { evaluateAiEligibility } from '../domain/guardrails.js';
import { ageAtDate } from '../domain/skinfolds.js';
import { resolveOperationId } from './operation-id.js';
import { withProviderReservation } from '../billing/ai-gate.js';
import { signedPhotoUrl } from '../repos/media.js';
import { logger } from '../lib/logger.js';
import {
  AiUnavailableError, chatCompletion, contentWithImages, estimateCostUsdMicros,
  isWithinDailyBudget, isWithinStudentMonthlyBudget, logGeneration, parseJsonResponse,
} from './client.js';
import {
  parseBodyAssessmentOutput, sanitizeBodyAssessmentOutput, validateBodyAssessment,
  type SanitizedBodyAssessment,
} from './schemas.js';
import { z } from 'zod';

/**
 * Avaliação corporal por foto (IA com visão).
 *
 * Estimativa visual é dado de apoio para o aluno monitorar mudanças — não é
 * medição clínica nem diagnóstico. Toda saída com confiança baixa, enquadramento
 * ruim ou flags de alerta entra como "pendente de revisão" e nunca como fato.
 * Custo por rodada na classe `gpt-4o-mini` ≈ R$0,01 (ver anexo de custos) — é
 * por isso que essa avaliação entra nas cotas do plano (1 rodada/semana = 4
 * fotos no Full) e no teto mensal por aluno.
 */

export const BODY_ASSESSMENT_SYSTEM_PROMPT = `Você é um assistente de avaliação corporal por fotos enviadas por um aluno de acompanhamento físico.

Regras:
- Responda somente em JSON, sem preâmbulo, seguindo este contrato:
  estimated_body_fat_pct (número ou null), confidence (low|medium|high),
  suspicious_photo (bool), posture_notes (string, opcional), distribution_notes
  (string, opcional), red_flags (array de strings, até 10), summary (string).
- estimar percentual de gordura por foto é IMPRECISO. Se o enquadramento, a
  iluminação ou a roupa não permitirem estimar com o mínimo de confiança,
  devolva estimated_body_fat_pct como null e suspicious_photo como true.
- Nunca use tom de diagnóstico médico, alerta clínico ou prescrição. Se algo
  parecer fora do padrão (assimetria acentuada, etc.), registre apenas como
  red_flag descritiva e não recomende tratamento.
- summary deve ser em português, curta e objetiva (1-3 frases).`;

export interface AssessmentPhoto {
  label: string;
  storagePath: string;
}

export interface BodyAssessmentResult {
  assessment: SanitizedBodyAssessment;
  warnings: string[];
  generationId: string;
  photoUrls: string[];
  /** % do percentual no último registro anterior (skinfold ou foto). */
  previousBodyFatPct: number | null;
}

async function recordBodyAssessment(input: {
  studentId: string;
  generationId: string;
  coachId: string | null;
  photoPaths: string[];
  assessment: SanitizedBodyAssessment;
  warnings: string[];
}): Promise<void> {
  unwrap(
    await db.from('body_assessments').insert({
      student_id: input.studentId,
      ai_generation_id: input.generationId,
      coach_id: input.coachId,
      photo_paths: input.photoPaths,
      estimated_body_fat_pct: input.assessment.estimatedBodyFatPct,
      confidence: input.assessment.confidence,
      suspicious_photo: input.assessment.suspiciousPhoto,
      posture_notes: input.assessment.postureNotes,
      distribution_notes: input.assessment.distributionNotes,
      red_flags: input.assessment.redFlags,
      summary: input.assessment.summary,
      guardrail_flags: input.warnings,
      review_status: input.warnings.length ? 'pending' : 'auto_released',
    }).select('id').single(),
  );
}

/** % gordura do registro anterior (skinfold ou foto) para comparar no delta. */
async function latestBodyFatPct(studentId: string): Promise<number | null> {
  const [fromPhoto, fromSkinfold] = await Promise.all([
    unwrapMaybe<{ estimated_body_fat_pct: number | null; created_at: string }>(
      await db.from('body_assessments').select('estimated_body_fat_pct, created_at')
        .eq('student_id', studentId).not('estimated_body_fat_pct', 'is', null)
        .order('created_at', { ascending: false }).limit(1).maybeSingle(),
    ),
    unwrapMaybe<{ estimated_body_fat_pct: number | null; measured_at: string }>(
      await db.from('skinfold_assessments').select('estimated_body_fat_pct, measured_at')
        .eq('student_id', studentId).not('estimated_body_fat_pct', 'is', null)
        .order('measured_at', { ascending: false }).limit(1).maybeSingle(),
    ),
  ]);

  const candidates: { at: string; value: number }[] = [];
  if (fromPhoto?.estimated_body_fat_pct !== null && fromPhoto?.estimated_body_fat_pct !== undefined) {
    candidates.push({ at: fromPhoto.created_at, value: Number(fromPhoto.estimated_body_fat_pct) });
  }
  if (fromSkinfold?.estimated_body_fat_pct !== null && fromSkinfold?.estimated_body_fat_pct !== undefined) {
    candidates.push({ at: fromSkinfold.measured_at, value: Number(fromSkinfold.estimated_body_fat_pct) });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => (a.at > b.at ? -1 : 1));
  return candidates[0]!.value;
}

export async function generateBodyAssessment(input: {
  student: Student;
  anamnesis: Anamnesis | null;
  photos: AssessmentPhoto[];
  operationId?: string;
  coachId?: string;
}): Promise<BodyAssessmentResult> {
  const { student } = input;
  if (input.photos.length < 2 || input.photos.length > 4) {
    throw new DomainError('Uma avaliação precisa de 2 a 4 fotos.');
  }

  const verdict = evaluateAiEligibility(student, input.anamnesis);
  if (!verdict.allowed) {
    throw new DomainError(verdict.message ?? 'A avaliação por IA não está liberada para você.');
  }
  if (!(await isWithinDailyBudget())) {
    throw new AiUnavailableError('O limite diário de uso da IA foi atingido. Tente novamente amanhã.');
  }
  // Cotação contra o teto mensal por aluno antes de reservar a cota da rodada.
  const headroom = estimateCostUsdMicros({
    model: config.AI_PHOTO_MODEL,
    promptTokens: 5_800,
    completionTokens: 700,
  });
  if (!(await isWithinStudentMonthlyBudget(student.id, headroom))) {
    throw new AiUnavailableError('O limite mensal de custo de IA do seu plano foi atingido.');
  }

  const photoUrls = (
    await Promise.all(input.photos.map((p) => signedPhotoUrl(p.storagePath, 600)))
  ).filter((url): url is string => url !== null);
  if (photoUrls.length === 0) {
    throw new DomainError('Não consegui acessar suas fotos agora. Tenta de novo em instantes.');
  }

  const profile = [
    student.sex ? (student.sex === 'female' ? 'sexo feminino' : student.sex === 'male' ? 'sexo masculino' : 'sexo não binário') : 'sexo não informado',
    ageAtDate(student.birth_date) ? `${ageAtDate(student.birth_date)} anos` : 'idade não informada',
  ].join(', ');
  const weight = input.anamnesis?.weight_kg ? `, peso ${input.anamnesis.weight_kg} kg` : '';
  const userPrompt = `Avalie a composição corporal deste aluno (${profile}${weight}). Fotos: frente, lado, costas e extra (se disponível).`;

  const operationId = resolveOperationId(input.operationId);
  const result = await withProviderReservation(
    {
      studentId: student.id,
      coachId: input.coachId,
      capability: 'ai_generation',
      quotaKey: 'photo_assessments',
      units: 1,
      operationId,
    },
    () =>
      chatCompletion(
        [
          { role: 'system', content: BODY_ASSESSMENT_SYSTEM_PROMPT },
          { role: 'user', content: contentWithImages(userPrompt, photoUrls.map((url) => ({ url }))) },
        ],
        { jsonMode: true, temperature: 0.2, model: config.AI_PHOTO_MODEL, operationId },
      ),
  );

  let parsed;
  try {
    parsed = parseBodyAssessmentOutput(parseJsonResponse<unknown>(result.text));
  } catch (error) {
    if (error instanceof z.ZodError) throw new AiUnavailableError('A IA devolveu uma avaliação fora do contrato.', false);
    throw error;
  }
  const assessment = sanitizeBodyAssessmentOutput(parsed);
  const warnings = validateBodyAssessment(assessment);

  const generationId = await logGeneration({
    studentId: student.id,
    coachId: input.coachId ?? null,
    purpose: 'body_assessment',
    systemPrompt: BODY_ASSESSMENT_SYSTEM_PROMPT,
    userPrompt,
    result,
    guardrailFlags: warnings,
    reviewStatus: warnings.length ? 'pending' : 'auto_released',
    operationId,
    decision: warnings.length ? 'allow_with_warnings' : 'allow',
  });

  await recordBodyAssessment({
    studentId: student.id,
    generationId,
    coachId: input.coachId ?? null,
    photoPaths: input.photos.map((p) => p.storagePath),
    assessment,
    warnings,
  });

  const previous = await latestBodyFatPct(student.id);
  if (warnings.length) {
    logger.warn({ studentId: student.id, warnings }, 'avaliação corporal com ressalvas');
  }

  return { assessment, warnings, generationId, photoUrls, previousBodyFatPct: previous };
}