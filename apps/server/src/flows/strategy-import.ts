import type { AiStrategyImport } from '@fitapp/contracts';
import { DomainError, toUserMessage } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import type { InboundMessage, OutboundMessage } from '../messaging/types.js';
import { clearState, setState } from '../repos/conversation.js';
import type { StudentContext } from '../repos/students.js';
import { STRATEGY_IMPORT_BUCKET, signedPhotoUrl, storeStrategyImportFile } from '../repos/media.js';
import { countPdfPages, renderPdfPagesToPng } from '../lib/pdf-render.js';
import {
  completeStrategyImportExtraction, confirmStrategyImport, createStrategyImport,
  failStrategyImportExtraction, getStrategyImport, markStrategyImportExtracting,
  rejectStrategyImport,
} from '../repos/strategy-imports.js';
import { extractStrategyFromImages, extractStrategyFromText } from '../ai/strategy-import.js';
import { activatePlan, createPlan } from '../repos/plans.js';
import { ensureMealSlotKeys } from '../domain/meal-slots.js';
import { canUseAi } from '../billing/plans.js';
import { AiUnavailableError } from '../ai/client.js';
import { mainMenu } from './menu.js';

/**
 * Importação de estratégia existente (cadia-refactor.md §6). Sempre
 * extração → interpretação apresentada → confirmação explícita → só então
 * `plans`. Nunca ativa nada sem o aluno confirmar (0038, `strategy_imports`).
 */
export async function startStrategyImport(ctx: StudentContext, msg: InboundMessage): Promise<OutboundMessage[]> {
  if (!(await canUseAi(ctx.student))) {
    return [{ text: 'A importação de plano é um recurso do plano Plus.', parseMode: 'plain' }];
  }
  await setState(msg.channel, msg.externalId, 'strategy_import.awaiting_material', {});
  return [{
    text: [
      '📥 *Importar plano*',
      '',
      'Manda o texto do plano (cole aqui), uma foto ou um PDF do documento.',
      'Eu leio, te mostro o que entendi, e só ativo depois que você confirmar.',
      '',
      'Para cancelar, manda /cancelar.',
    ].join('\n'),
    parseMode: 'markdown',
  }];
}

export async function continueStrategyImport(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepKey: string,
): Promise<OutboundMessage[]> {
  if (stepKey !== 'awaiting_material') {
    await clearState(msg.channel, msg.externalId);
    return [mainMenu(ctx)];
  }

  await clearState(msg.channel, msg.externalId);

  try {
    if (msg.media?.kind === 'image') return await handleImageImport(ctx, msg);
    if (msg.media?.kind === 'document') return await handleDocumentImport(ctx, msg);
    if (input.trim().length >= 20) return await handleTextImport(ctx, input.trim());
    return [{
      text: 'Não recebi texto suficiente nem um arquivo. Manda /importar de novo com o material completo.',
      parseMode: 'plain',
    }];
  } catch (err) {
    if (err instanceof DomainError || err instanceof AiUnavailableError) {
      return [{ text: toUserMessage(err), parseMode: 'plain' }];
    }
    logger.error({ err, studentId: ctx.student.id }, 'falha ao importar estratégia');
    return [{ text: 'Não consegui processar esse material agora. Tenta de novo em instantes.', parseMode: 'plain' }];
  }
}

async function handleTextImport(ctx: StudentContext, text: string): Promise<OutboundMessage[]> {
  const record = await createStrategyImport({ studentId: ctx.student.id, sourceKind: 'text', rawText: text });
  await markStrategyImportExtracting(record.id);
  try {
    const { draft, generationId } = await extractStrategyFromText({ studentId: ctx.student.id, text });
    await completeStrategyImportExtraction({ id: record.id, draft, aiGenerationId: generationId });
    return presentDraft(record.id, draft);
  } catch (err) {
    await failStrategyImportExtraction(record.id, err instanceof Error ? err.message : String(err));
    throw err;
  }
}

async function handleImageImport(ctx: StudentContext, msg: InboundMessage): Promise<OutboundMessage[]> {
  const media = msg.media!;
  const { path } = await storeStrategyImportFile(ctx.student.id, msg.channel, media.providerId, 'image');
  const record = await createStrategyImport({ studentId: ctx.student.id, sourceKind: 'image', sourcePhotoPath: path });
  await markStrategyImportExtracting(record.id);
  try {
    const url = await signedPhotoUrl(path, 600, STRATEGY_IMPORT_BUCKET);
    if (!url) throw new DomainError('Não consegui acessar o arquivo agora. Tenta de novo.');
    const { draft, generationId } = await extractStrategyFromImages({ studentId: ctx.student.id, imageUrls: [url] });
    await completeStrategyImportExtraction({ id: record.id, draft, aiGenerationId: generationId });
    return presentDraft(record.id, draft);
  } catch (err) {
    await failStrategyImportExtraction(record.id, err instanceof Error ? err.message : String(err));
    throw err;
  }
}

async function handleDocumentImport(ctx: StudentContext, msg: InboundMessage): Promise<OutboundMessage[]> {
  const media = msg.media!;
  if (!(media.mimeType ?? '').includes('pdf')) {
    return [{ text: 'Por enquanto só leio PDF como documento. Manda o texto colado ou uma foto.', parseMode: 'plain' }];
  }

  const { path, buffer } = await storeStrategyImportFile(ctx.student.id, msg.channel, media.providerId, 'pdf');
  const record = await createStrategyImport({ studentId: ctx.student.id, sourceKind: 'pdf', sourcePdfPath: path });
  await markStrategyImportExtracting(record.id);
  try {
    const { pageCount, truncated } = await countPdfPages(buffer);
    if (pageCount === 0) throw new DomainError('Não consegui ler nenhuma página desse PDF.');

    const pages = await renderPdfPagesToPng(buffer, { maxPages: 6 });
    // Data URI em vez de subir cada página ao Storage: são imagens
    // transitórias, só para a extração — o PDF original já ficou guardado.
    const imageUrls = pages.map((png) => `data:image/png;base64,${png.toString('base64')}`);

    const { draft, generationId } = await extractStrategyFromImages({ studentId: ctx.student.id, imageUrls });
    await completeStrategyImportExtraction({ id: record.id, draft, aiGenerationId: generationId });

    const messages = presentDraft(record.id, draft);
    if (truncated) {
      messages.unshift({ text: `Esse PDF tem mais de ${pageCount} páginas — li só as ${pageCount} primeiras.`, parseMode: 'plain' });
    }
    return messages;
  } catch (err) {
    await failStrategyImportExtraction(record.id, err instanceof Error ? err.message : String(err));
    throw err;
  }
}

function presentDraft(importId: string, draft: AiStrategyImport): OutboundMessage[] {
  const mealsBlock = draft.meals.length
    ? draft.meals.map((meal) =>
      `*${meal.name}*${meal.time ? ` (${meal.time})` : ''}\n${meal.items.map((item) => `  • ${item.food} — ${item.qty}${item.unit}`).join('\n')}`,
    ).join('\n\n')
    : '_Não consegui identificar refeições estruturadas neste material._';

  const macros = [draft.target_protein_g, draft.target_carbs_g, draft.target_fat_g].some((v) => v !== null)
    ? `P: ${draft.target_protein_g ?? '?'}g · C: ${draft.target_carbs_g ?? '?'}g · G: ${draft.target_fat_g ?? '?'}g`
    : null;

  const lines = [
    '📋 *Foi isso que eu entendi do seu plano:*',
    '',
    mealsBlock,
    '',
    draft.target_kcal !== null ? `🎯 Meta: ${draft.target_kcal} kcal` : null,
    macros,
    draft.water_liters !== null ? `💧 Água: ${draft.water_liters} L/dia` : null,
    draft.supplements.length ? `💊 Suplementos citados (só registro, sem avaliação): ${draft.supplements.join(', ')}` : null,
    draft.professional_name ? `👤 Profissional: ${draft.professional_name}` : null,
    draft.valid_until ? `📅 Validade/revisão: ${draft.valid_until}` : null,
    draft.extraction_confidence === 'low' ? '\n⚠️ Tive baixa confiança nessa extração — confere com atenção antes de confirmar.' : null,
    draft.extraction_notes.length ? `\n_Observações: ${draft.extraction_notes.join('; ')}_` : null,
  ].filter((line): line is string => Boolean(line));

  return [
    { text: lines.join('\n'), parseMode: 'markdown' },
    {
      text: 'Confirma esse plano como sua estratégia ativa?',
      parseMode: 'plain',
      buttons: [
        { label: '✅ Confirmar e ativar', data: `stratimport:confirm:${importId}` },
        { label: '❌ Não é isso', data: `stratimport:reject:${importId}` },
      ],
    },
  ];
}

export async function confirmStrategyImportById(ctx: StudentContext, importId: string): Promise<OutboundMessage[]> {
  const record = await getStrategyImport(importId, ctx.student.id);
  if (!record || record.status !== 'ready_for_review' || !record.extracted_draft) {
    return [{ text: 'Essa importação não está mais disponível para confirmar. Manda /importar de novo.', parseMode: 'plain' }];
  }
  const draft = record.extracted_draft;

  const notesParts = [
    draft.notes,
    draft.water_liters !== null ? `Água: ${draft.water_liters} L/dia.` : null,
    draft.supplements.length ? `Suplementos citados: ${draft.supplements.join(', ')}.` : null,
    draft.professional_name ? `Profissional: ${draft.professional_name}.` : null,
    draft.valid_until ? `Validade/revisão: ${draft.valid_until}.` : null,
  ].filter((part): part is string => Boolean(part));

  const plan = await createPlan({
    studentId: ctx.student.id,
    kind: 'diet',
    title: draft.title,
    content: {
      meals: ensureMealSlotKeys(draft.meals),
      ...(notesParts.length ? { notes: notesParts.join(' ') } : {}),
    },
    createdBy: 'student',
    source: draft.professional_name ? 'imported_professional' : 'imported_other',
    targetKcal: draft.target_kcal,
    targetProteinG: draft.target_protein_g,
    targetCarbsG: draft.target_carbs_g,
    targetFatG: draft.target_fat_g,
  });
  const activated = await activatePlan(plan.id);
  await confirmStrategyImport(importId, activated.id);

  return [
    { text: '✅ Plano importado e ativado. A partir de agora ele é sua estratégia atual.', parseMode: 'plain' },
    mainMenu(ctx),
  ];
}

export async function rejectStrategyImportById(ctx: StudentContext, importId: string): Promise<OutboundMessage[]> {
  const record = await getStrategyImport(importId, ctx.student.id);
  if (record && record.status === 'ready_for_review') await rejectStrategyImport(importId);
  return [
    { text: 'Sem problema, não ativei nada. Manda /importar de novo quando tiver o material certo.', parseMode: 'plain' },
    mainMenu(ctx),
  ];
}
