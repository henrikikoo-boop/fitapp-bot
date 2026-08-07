import { config, features } from '../config.js';
import { AI_DISCLAIMER_SHORT } from '../domain/guardrails.js';
import { db } from '../lib/db.js';
import { DomainError, ForbiddenError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import type { InboundMessage, OutboundMessage } from '../messaging/types.js';
import { clearState, setState } from '../repos/conversation.js';
import { getLatestAnamnesis, type StudentContext } from '../repos/students.js';
import { generateBodyAssessment, validateAssessmentPhoto, type AssessmentPhoto } from '../ai/assessment.js';
import { AiUnavailableError } from '../ai/client.js';
import { BillingProviderDeniedError } from '../billing/ai-gate.js';
import { canUseAi } from '../billing/plans.js';
import {
  BODY_GUIDE_LABELS, bodyGuidePath, removeProgressPhoto, signedPhotoUrl,
  storeBodyGuidePhoto, storeProgressPhoto, BODY_EVOLUTION_BUCKET,
} from '../repos/media.js';
import { listMeasurements } from '../repos/tracking.js';
import { mainMenu } from './menu.js';
import { sendProcessingStatus } from './processing-status.js';

// -----------------------------------------------------------------------------
// Avaliação corporal por foto
// -----------------------------------------------------------------------------

const PHOTO_ASSESS_LABELS: Readonly<Record<string, string>> = {
  frente: 'de frente',
  costas: 'de costas',
  'lateral-esquerda': 'lateral esquerda',
  'lateral-direita': 'lateral direita',
};

/**
 * Rótulo usado só na checagem de qualidade por foto — distinto de
 * PHOTO_ASSESS_LABELS (que é o que o aluno vê). Esquerda vs. direita numa
 * foto de perfil é ambíguo mesmo pra um humano (lado anatômico do aluno vs.
 * lado de quem olha a foto), e generateBodyAssessment nunca usa qual dos dois
 * lados é qual — só quer duas fotos de perfil, uma de cada. Pedir pro modelo
 * de visão decidir "é a esquerda ou a direita" só cria chance de rejeitar uma
 * foto lateral válida por ter "adivinhado" o lado errado.
 */
const PHOTO_QUALITY_CHECK_LABELS: Readonly<Record<string, string>> = {
  frente: 'de frente',
  costas: 'de costas',
  'lateral-esquerda': 'lateral (de perfil, esquerdo ou direito)',
  'lateral-direita': 'lateral (de perfil, esquerdo ou direito)',
};

/** Ordem obrigatória das 4 fotos da avaliação corporal. */
const PHOTO_ASSESS_SEQUENCE: readonly string[] = ['frente', 'costas', 'lateral-esquerda', 'lateral-direita'];

/** Há medida (antropométrica ou peso) registrada nos últimos ~7 dias? Só leitura, best-effort. */
async function hasRecentMeasurement(studentId: string, days = 7): Promise<boolean> {
  try {
    const latest = (await listMeasurements(studentId, 1))[0];
    if (!latest) return false;
    const at = new Date(latest.measured_at).getTime();
    return Number.isFinite(at) && Date.now() - at <= days * 86_400_000;
  } catch (err) {
    logger.debug({ err }, 'consulta de medidas recentes falhou (ignorada)');
    return false;
  }
}

/** Há avaliação de dobras (Pollock 7) nos últimos ~7 dias? Só leitura, best-effort. */
async function hasRecentSkinfold(studentId: string, days = 7): Promise<boolean> {
  try {
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const { data } = await db
      .from('skinfold_assessments')
      .select('measured_at')
      .eq('student_id', studentId)
      .gte('measured_at', since)
      .limit(1)
      .maybeSingle();
    return data !== null && data !== undefined;
  } catch (err) {
    logger.debug({ err }, 'consulta de dobras recentes falhou (ignorada)');
    return false;
  }
}

function confidenceLabel(level: 'low' | 'medium' | 'high'): string {
  return { low: 'baixa', medium: 'média', high: 'alta' }[level];
}

/**
 * Wizard de avaliação por foto (1 rodada/semana no plano Full).
 *
 * As fotos ficam no bucket privado de progresso (o mesmo das fotos de
 * check-in), mas a avaliação é uma geração de IA: a cota `photo_assessments`
 * só é consumida na reserva dentro de `generateBodyAssessment`, junto com o
 * teto mensal de custo por aluno.
 */
export async function startPhotoAssessment(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  if (!(await canUseAi(ctx.student))) {
    throw new ForbiddenError(
      'A avaliação por foto faz parte do plano Assistente com IA. Manda /planos para ver como ativar.',
    );
  }
  if (!features.ai) {
    throw new DomainError('A avaliação por IA está temporariamente indisponível.');
  }

  await setState(msg.channel, msg.externalId, 'photo.assess.frente', { photos: [] });

  // Instrução ilustrada: se as fotos-guia existirem, o aluno vê a pose exata
  // (frente, costas, lateral esquerda e lateral direita, braços abaixados).
  const guideUrls = (
    await Promise.all(
      BODY_GUIDE_LABELS.map((label) => signedPhotoUrl(bodyGuidePath(label), 600, BODY_EVOLUTION_BUCKET)),
    )
  ).filter((url): url is string => url !== null);

  return [
    {
      text: [
        '📸 *Avaliação corporal por foto*',
        '',
        'Manda 4 fotos de corpo inteiro, com roupa justa e boa luz:',
        '1. De frente',
        '2. De costas',
        '3. Lateral esquerda',
        '4. Lateral direita',
        '',
        'Sempre com os *braços abaixados* ao lado do corpo.',
        '',
        guideUrls.length === BODY_GUIDE_LABELS.length
          ? 'As imagens acima são apenas exemplos. Você vai enviar uma foto por vez.'
          : 'Você vai enviar uma foto por vez.',
      ].join('\n'),
      parseMode: 'markdown',
      images: guideUrls.length === BODY_GUIDE_LABELS.length ? guideUrls.map((url) => ({ url })) : undefined,
    },
    {
      text: '👉 Primeiro, envie *somente uma foto de frente*: corpo inteiro, braços abaixados e boa luz.',
      parseMode: 'markdown',
      buttons: [{ label: 'Cancelar', data: '/cancelar' }],
    },
  ];
}

export async function continuePhotoAssessment(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepKey: string,
  draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  const photos = (draft.photos ?? []) as AssessmentPhoto[];

  if (stepKey === 'retry') return runPhotoAssessment(ctx, msg, photos);

  if (msg.media?.kind !== 'image') {
    return [
      {
        text: `Manda a foto ${PHOTO_ASSESS_LABELS[stepKey] ?? ''} como foto (câmera ou arquivo de imagem), corpo inteiro, braços abaixados e boa luz.`,
        parseMode: 'plain',
      },
    ];
  }

  const { path } = await storeProgressPhoto(ctx.student.id, msg.channel, msg.media.providerId);

  await sendProcessingStatus(msg.channel, msg.externalId, '🔎 Validando a foto...');

  const quality = await validateAssessmentPhoto({
    storagePath: path,
    expectedLabel: PHOTO_QUALITY_CHECK_LABELS[stepKey] ?? stepKey,
    operationId: `${msg.channel}:${msg.externalId}:photo-quality:${stepKey}:${msg.providerMessageId ?? Date.now()}`,
  });
  if (!quality.accepted) {
    await removeProgressPhoto(path);
    return [{
      text: [
        `⚠️ Essa foto não parece ser uma boa foto ${PHOTO_ASSESS_LABELS[stepKey] ?? 'para esta etapa'} — não contei ela.`,
        `Motivo: ${quality.reason}`,
        '',
        `Envie novamente *somente uma foto ${PHOTO_ASSESS_LABELS[stepKey] ?? ''}*, com o corpo inteiro, braços abaixados e boa luz.`,
      ].join('\n'),
      parseMode: 'markdown',
      buttons: [{ label: 'Cancelar', data: '/cancelar' }],
    }];
  }
  const nextPhotos = [...photos, { label: stepKey, storagePath: path }];

  const index = PHOTO_ASSESS_SEQUENCE.indexOf(stepKey);
  const next = PHOTO_ASSESS_SEQUENCE[index + 1] ?? null;
  if (next) {
    await setState(msg.channel, msg.externalId, `photo.assess.${next}`, { photos: nextPhotos });
    return [
      {
        text: `✅ Conferi o enquadramento. Recebi a foto ${PHOTO_ASSESS_LABELS[stepKey] ?? ''}. Agora envie *somente uma foto ${PHOTO_ASSESS_LABELS[next] ?? ''}*:`,
        parseMode: 'markdown',
      },
    ];
  }

  return runPhotoAssessment(ctx, msg, nextPhotos);
}

async function runPhotoAssessment(
  ctx: StudentContext,
  msg: InboundMessage,
  photos: AssessmentPhoto[],
): Promise<OutboundMessage[]> {
  if (photos.length !== PHOTO_ASSESS_SEQUENCE.length) {
    return [
      {
        text: 'Preciso das 4 fotos (frente, costas, lateral esquerda e lateral direita). Manda /avaliacao para recomeçar.',
        parseMode: 'plain',
      },
    ];
  }

  await sendProcessingStatus(msg.channel, msg.externalId, '🤖 Analisando suas 4 fotos...');

  let result;
  try {
    result = await generateBodyAssessment({
      student: ctx.student,
      anamnesis: await getLatestAnamnesis(ctx.student.id),
      photos,
      operationId: `${msg.channel}:${msg.externalId}:${msg.providerMessageId ?? 'assessment'}`,
    });
  } catch (err) {
    // Preserve the authenticated wizard and all four uploaded paths. A
    // transient AI/provider error must not send the student back to /comecar
    // or force another sensitive photo upload.
    await setState(msg.channel, msg.externalId, 'photo.assess.retry', { photos });
    if (err instanceof BillingProviderDeniedError) {
      return [
        {
          text: 'Sua cota de avaliações por foto deste ciclo acabou (1 rodada/semana no plano Full). Ela renova no próximo ciclo — ou manda /planos para ver as opções.',
          parseMode: 'plain',
        },
      ];
    }
    if (err instanceof AiUnavailableError) {
      return [{
        text: `${err.message}\n\nSuas 4 fotos ficaram guardadas. Quando quiser, toque em *Tentar análise novamente*.`,
        parseMode: 'markdown',
        buttons: [
          { label: '🔁 Tentar análise novamente', data: 'photo:retry' },
          { label: 'Cancelar', data: '/cancelar' },
        ],
      }];
    }
    logger.error({ err, studentId: ctx.student.id }, 'falha ao concluir avaliação corporal por foto');
    return [{
      text: 'Não consegui concluir a avaliação agora, mas suas 4 fotos ficaram preservadas. Tente novamente sem precisar reenviar tudo.',
      parseMode: 'plain',
      buttons: [
        { label: '🔁 Tentar análise novamente', data: 'photo:retry' },
        { label: 'Cancelar', data: '/cancelar' },
      ],
    }];
  }

  await clearState(msg.channel, msg.externalId);

  const a = result.assessment;
  const lines = ['🤖 *Avaliação corporal (estimativa visual)*', ''];

  if (a.estimatedBodyFatPct !== null) {
    lines.push(`Percentual de gordura estimado: **${a.estimatedBodyFatPct}%**`);
    const previous = result.previousBodyFatPct;
    if (previous !== null) {
      const delta = Number((a.estimatedBodyFatPct - previous).toFixed(1));
      lines.push(`Último registro: ${previous}% (Δ ${delta > 0 ? '+' : ''}${delta} pp)`);
    }
    lines.push(`Confiança da estimativa: ${confidenceLabel(a.confidence)}`);
  } else {
    lines.push('Não consegui estimar o percentual de gordura com segurança nesta rodada.');
  }

  if (a.postureNotes) lines.push('', `Postura: ${a.postureNotes}`);
  if (a.distributionNotes) lines.push('', `Distribuição de gordura: ${a.distributionNotes}`);
  if (a.redFlags.length) {
    lines.push('', '⚠️ Pontos de atenção:', ...a.redFlags.map((flag) => `• ${flag}`));
  }
  lines.push('', a.summary);

  if (a.suspiciousPhoto || a.confidence === 'low') {
    lines.push(
      '',
      '⚠️ As fotos não estavam ideais (iluminação, enquadramento ou roupa) — esta estimativa é pouco confiável. Tenta de novo com luz boa e corpo inteiro.',
    );
  }
  if (result.warnings.length) {
    lines.push('', '⚠️ Esta avaliação ficou marcada para revisão profissional:');
    lines.push(...result.warnings.map((w) => `• ${w}`));
  }

  lines.push('', AI_DISCLAIMER_SHORT);

  const messages: OutboundMessage[] = [{ text: lines.join('\n'), parseMode: 'markdown' }];

  if (!(await hasRecentSkinfold(ctx.student.id))) {
    messages.push({
      text: '💡 As dobras subcutâneas (Pollock 7) são o que mais aumentam a precisão dessa estimativa.',
      parseMode: 'plain',
    });
  }

  if (!(await hasRecentMeasurement(ctx.student.id))) {
    messages.push({
      text: '📏 Quer registrar as medidas também? Foto + medidas dá uma leitura mais completa.',
      parseMode: 'plain',
      buttons: [{ label: '📏 Registrar medidas', data: 'measure:anthropometric' }],
    });
  }

  messages.push(mainMenu(ctx));
  return messages;
}

// -----------------------------------------------------------------------------
// Fotos-guia de pose (admin)
// -----------------------------------------------------------------------------
//
// O dono manda /guia e envia as 4 fotos-modelo (frente, costas, lateral
// esquerda, lateral direita) que ilustram a instrução da avaliação corporal.
// Acesso restrito: só o externalId em BODY_GUIDE_ADMIN_IDS envia.

const BODY_GUIDE_LABEL_ORDER: readonly string[] = [...BODY_GUIDE_LABELS];

export function isBodyGuideAdmin(externalId: string): boolean {
  const admins = new Set(
    (config.BODY_GUIDE_ADMIN_IDS ?? '').split(',').map((id) => id.trim()).filter(Boolean),
  );
  return admins.has(externalId);
}

export async function startBodyGuideSetup(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  if (!isBodyGuideAdmin(msg.externalId)) {
    return [{ text: 'Comando indisponível.', parseMode: 'plain' }];
  }

  await setState(msg.channel, msg.externalId, 'guide.frente', {});
  return [
    {
      text: [
        '📸 *Fotos-guia da avaliação corporal*',
        '',
        'Manda as 4 fotos-modelo, sempre com braços abaixados:',
        '1. De frente',
        '2. De costas',
        '3. Lateral esquerda',
        '4. Lateral direita',
        '',
        'Começa com a foto *de frente*:',
      ].join('\n'),
      parseMode: 'markdown',
      buttons: [{ label: 'Cancelar', data: '/cancelar' }],
    },
  ];
}

export async function continueBodyGuideSetup(
  ctx: StudentContext,
  msg: InboundMessage,
  stepKey: string,
  draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  if (msg.media?.kind !== 'image') {
    return [
      {
        text: `Manda a foto ${PHOTO_ASSESS_LABELS[stepKey] ?? ''} como imagem.`,
        parseMode: 'plain',
      },
    ];
  }

  const label = stepKey as (typeof BODY_GUIDE_LABELS)[number];
  await storeBodyGuidePhoto(msg.channel, msg.media.providerId, label);

  const index = BODY_GUIDE_LABEL_ORDER.indexOf(stepKey);
  const next = BODY_GUIDE_LABEL_ORDER[index + 1];
  if (next) {
    await setState(msg.channel, msg.externalId, `guide.${next}`, draft);
    return [
      {
        text: `✅ Guardei a foto ${PHOTO_ASSESS_LABELS[stepKey] ?? ''}. Agora manda ${PHOTO_ASSESS_LABELS[next] ?? ''}:`,
        parseMode: 'plain',
      },
    ];
  }

  await clearState(msg.channel, msg.externalId);
  return [
    {
      text: '🎉 Guia atualizado! A instrução da avaliação corporal agora mostra as 4 posições (frente, costas, lateral esquerda e lateral direita, braços abaixados).',
      parseMode: 'plain',
    },
  ];
}
