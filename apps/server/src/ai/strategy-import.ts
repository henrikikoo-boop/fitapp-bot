import { z } from 'zod';
import { aiStrategyImportSchema, type AiStrategyImport } from '@fitapp/contracts';
import { config } from '../config.js';
import { withProviderReservation } from '../billing/ai-gate.js';
import { resolveOperationId } from './operation-id.js';
import { AiUnavailableError, chatCompletion, contentWithImages, logGeneration, parseJsonResponse } from './client.js';

/**
 * Importação de estratégia existente (cadia-refactor.md §6). Texto, imagem
 * ou PDF (já convertido em imagens por página, lib/pdf-render.ts) passam
 * pelo mesmo contrato de saída — quem chama só varia o conteúdo enviado ao
 * modelo. Nunca ativa nada sozinho: a extração é sempre apresentada para
 * revisão e confirmação do aluno antes de virar um `plans`.
 */
export const STRATEGY_IMPORT_SYSTEM_PROMPT = `Você extrai dados estruturados de um plano de alimentação que o aluno já segue, colado como texto ou enviado como foto/PDF.

Regras:
- Responda somente em JSON, seguindo o contrato: title, meals (array de
  {name, time?, items: [{food, qty, unit, kcal?, p?, c?, f?}], notes?}),
  target_kcal, target_protein_g, target_carbs_g, target_fat_g, water_liters
  (todos number ou null), supplements (array de string — só o nome),
  professional_name (string ou null, só se o documento citar quem prescreveu),
  valid_until (data YYYY-MM-DD ou null), notes, extraction_confidence
  (low|medium|high), extraction_notes (array de string com o que ficou
  ambíguo ou não deu para extrair).
- Extraia só o que está explícito no material. Nunca invente refeição,
  quantidade ou alvo que não apareça no texto/imagem.
- Suplementos entram só como REGISTRO do nome citado — nunca avalie dose,
  indicação ou faça recomendação sobre eles.
- Se o material não for reconhecível como plano de alimentação, devolva
  meals vazio e extraction_confidence "low", explicando o motivo em
  extraction_notes — não force uma interpretação.`;

function parseAndValidate(text: string): AiStrategyImport {
  try {
    return aiStrategyImportSchema.parse(parseJsonResponse<unknown>(text));
  } catch (error) {
    if (error instanceof z.ZodError) throw new AiUnavailableError('A IA devolveu uma extração fora do contrato.', false);
    throw error;
  }
}

export interface StrategyExtractionResult {
  draft: AiStrategyImport;
  generationId: string;
}

export async function extractStrategyFromText(input: {
  studentId: string;
  text: string;
  operationId?: string;
}): Promise<StrategyExtractionResult> {
  const operationId = resolveOperationId(input.operationId);
  const userPrompt = `Texto do plano colado pelo aluno:\n\n${input.text.slice(0, 8000)}`;

  const result = await withProviderReservation(
    { studentId: input.studentId, capability: 'ai_generation', quotaKey: 'diets', units: 1, operationId },
    () => chatCompletion(
      [
        { role: 'system', content: STRATEGY_IMPORT_SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
      { jsonMode: true, temperature: 0.2, operationId },
    ),
  );

  const draft = parseAndValidate(result.text);
  const generationId = await logGeneration({
    studentId: input.studentId, purpose: 'strategy_import_text', systemPrompt: STRATEGY_IMPORT_SYSTEM_PROMPT,
    userPrompt, result, reviewStatus: 'auto_released', operationId, decision: 'allow',
  });
  return { draft, generationId };
}

export async function extractStrategyFromImages(input: {
  studentId: string;
  imageUrls: string[];
  operationId?: string;
}): Promise<StrategyExtractionResult> {
  const operationId = resolveOperationId(input.operationId);
  const userPrompt = input.imageUrls.length > 1
    ? `Extraia os dados deste plano — as imagens são páginas em sequência do mesmo documento (${input.imageUrls.length} páginas).`
    : 'Extraia os dados deste plano a partir da imagem.';

  const result = await withProviderReservation(
    { studentId: input.studentId, capability: 'ai_generation', quotaKey: 'diets', units: 1, operationId },
    () => chatCompletion(
      [
        { role: 'system', content: STRATEGY_IMPORT_SYSTEM_PROMPT },
        { role: 'user', content: contentWithImages(userPrompt, input.imageUrls.map((url) => ({ url }))) },
      ],
      { jsonMode: true, temperature: 0.2, model: config.AI_PHOTO_MODEL, operationId },
    ),
  );

  const draft = parseAndValidate(result.text);
  const generationId = await logGeneration({
    studentId: input.studentId, purpose: 'strategy_import_image', imageCount: input.imageUrls.length,
    systemPrompt: STRATEGY_IMPORT_SYSTEM_PROMPT, userPrompt, result, reviewStatus: 'auto_released',
    operationId, decision: 'allow',
  });
  return { draft, generationId };
}
