import { features } from '../config.js';
import { AI_DISCLAIMER, AI_DISCLAIMER_SHORT, evaluateAiEligibility } from '../domain/guardrails.js';
import { formatDietPlan, formatProgress, formatWorkoutPlan } from '../domain/format.js';
import { buildProgressReportPdf, type PdfReportData } from '../domain/pdf-report.js';
import { ageAtDate } from '../domain/skinfolds.js';
import { DomainError, ForbiddenError, toUserMessage } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import type { InboundMessage, OutboundMessage } from '../messaging/types.js';
import { clearState, getState, logMessage, setState } from '../repos/conversation.js';
import { activatePlan, getActivePlan } from '../repos/plans.js';
import {
  acceptTerms, attachStudentToCoach, createSelfServeStudent, findCoachByChannel,
  findStudentByChannel, getLatestAnamnesis, listStudentsOfCoach, touchChannel,
  touchStudentSeen, updateStudent, type StudentContext,
} from '../repos/students.js';
import {
  computeHabitStreaks, computeProgress, listCheckins, listMeasurements,
  listSkinfoldAssessments,
  recordMeasurement, recordSkinfoldAssessment,
  todayInTimezone, upsertCheckin,
} from '../repos/tracking.js';
import { generateDietPlan, generateProgressSummary, generateWorkoutPlan } from '../ai/generate.js';
import { generateBodyAssessment, type AssessmentPhoto } from '../ai/assessment.js';
import { analyzeMealPhoto } from '../ai/meal.js';
import { generateSecondOpinion } from '../ai/opinion.js';
import { buildAdaptationContext } from '../ai/adaptation.js';
import { AiUnavailableError } from '../ai/client.js';
import { BillingProviderDeniedError, withWhisperReservation } from '../billing/ai-gate.js';
import { WhisperNotConfiguredError } from '../whisper/adapter.js';
import { nextStep, splitAnswers, stepById, progressLabel, type AnswerValue } from './anamnesis.js';
import { db, unwrap, unwrapMaybe, type Coach, type Measurement } from '../lib/db.js';
import {
  findOpenInvite, getCoach, linkCoachChannel, redeemInvite,
} from '../repos/invites.js';
import {
  buildCheckoutLink, buildPortalLink, canUseAi, formatPrice, listStudentProducts,
} from '../billing/plans.js';
import { scheduleNextCheckinReminder } from '../jobs/scheduler.js';
import { attachPhotoToToday, deleteAllPhotos, downloadMedia, storeProgressPhoto } from '../repos/media.js';

const PRODUCT_DISPLAY_NAME = 'Cadia';
/**
 * Roteador do bot. Recebe uma mensagem já normalizada e devolve as respostas.
 *
 * É deliberadamente puro em relação ao canal: não sabe se veio do Telegram ou
 * do WhatsApp. Toda a lógica de produto vive aqui, e é por isso que suportar a
 * segunda plataforma custa um adapter, não uma segunda implementação.
 */

export async function handleMessage(msg: InboundMessage): Promise<OutboundMessage[]> {
  const input = (msg.callbackData ?? msg.text ?? '').trim();

  let ctx = await findStudentByChannel(msg.channel, msg.externalId);

  if (!ctx) {
    // Antes de criar aluno, verifica se este chat é de um coach já vinculado —
    // senão o profissional viraria aluno de si mesmo na primeira mensagem.
    const coach = await findCoachByChannel(msg.channel, msg.externalId);
    if (coach) return handleCoachMessage(coach, msg, input);

    // `/vincular CODIGO` é como um coach conecta o chat ao perfil dele. Tem que
    // ser tratado aqui, antes de qualquer cadastro de aluno.
    if (/^\/vincular\b/i.test(input)) {
      return linkCoachAccount(msg, input);
    }

    ctx = await createSelfServeStudent(msg.channel, msg.externalId, msg.displayName);
    logger.info({ studentId: ctx.student.id, channel: msg.channel }, 'novo aluno');
    return welcome();
  }

  await Promise.all([touchChannel(ctx.channel.id), touchStudentSeen(ctx.student.id)]);
  await logMessage({
    kind: msg.channel,
    externalId: msg.externalId,
    studentId: ctx.student.id,
    direction: 'in',
    body: input.slice(0, 2000),
    providerMessageId: msg.providerMessageId,
  });

  try {
    return await route(ctx, msg, input, msg.providerMessageId ? msg.channel + ':' + msg.externalId + ':' + msg.providerMessageId : undefined);
  } catch (err) {
    if (!(err instanceof DomainError) && !(err instanceof ForbiddenError)) {
      logger.error({ err, studentId: ctx.student.id }, 'falha ao tratar mensagem');
    }
    return [{ text: toUserMessage(err), parseMode: 'plain' }];
  }
}

async function route(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  operationId?: string,
): Promise<OutboundMessage[]> {
  const lower = input.toLowerCase();

  // /cancelar tem prioridade sobre qualquer fluxo em andamento: é a saída de
  // emergência de quem se perdeu no meio de um questionário.
  if (lower === '/cancelar' || lower === 'cancelar') {
    await clearState(msg.channel, msg.externalId);
    return [{ text: 'Beleza, cancelei. Manda /menu quando quiser recomeçar.', parseMode: 'plain' }];
  }

  // Imagem sempre olha o fluxo ativo antes: durante a avaliação por foto ou a
  // refeição por foto, a foto (com ou sem legenda) pertence ao wizard.
  if (msg.media?.kind === 'image') {
    const photoState = await getState(msg.channel, msg.externalId);
    if (photoState && photoState.step.startsWith('photo.assess')) {
      return continuePhotoAssessment(
        ctx, msg, input, photoState.step.slice('photo.assess.'.length), photoState.draft,
      );
    }
    if (photoState && photoState.step.startsWith('meal.')) {
      return continueMealPhoto(ctx, msg);
    }
    // Foto sem legenda é foto de progresso. Precisa vir antes do roteamento por
    // texto: com `input` vazio, cairia no "não entendi" — que é como o bot se
    // comportava e era péssimo para quem acabou de mandar uma foto do espelho.
    if (!input) return handleProgressPhoto(ctx, msg);
  }

  // Áudio: transcreve e roteia o texto transcrito como se fosse digitado.
  // Em geral a mensagem chega sem texto; mas se veio com legenda, usa a fala.
  if (msg.media?.kind === 'audio') {
    return handleAudioCommand(ctx, msg, operationId);
  }

  const state = await getState(msg.channel, msg.externalId);
  if (state && state.step !== 'idle' && !lower.startsWith('/')) {
    return continueFlow(ctx, msg, input, state.step, state.draft);
  }

  switch (true) {
    case lower === '/start' || lower === '/comecar' || lower === '/começar':
      return welcome();

    case lower === 'aceito' || input === 'accept:terms':
      await acceptTerms(ctx.student.id);
      return [
        { text: '✅ Registrado, obrigado.', parseMode: 'plain' },
        ...(await startAnamnesis(ctx, msg)),
      ];

    case lower === '/menu' || input === 'menu:main':
      return [mainMenu(ctx)];

    case lower === '/anamnese' || input === 'menu:anamnesis':
      return startAnamnesis(ctx, msg);

    case lower === '/peso' || input === 'menu:weight':
      await setState(msg.channel, msg.externalId, 'measure.weight', {});
      return [measurePrompt(MEASURE_SEQUENCE[0]!)];

    case lower === '/medidas' || input === 'menu:measures':
      return [measurementChoice()];

    case input === 'measure:anthropometric':
      return startAnthropometric(ctx, msg);

    case input === 'measure:skinfolds':
      return startSkinfolds(ctx, msg);

    case input.startsWith('measure:skinfolds:'):
      return startSkinfolds(ctx, msg, input.slice('measure:skinfolds:'.length));

    case lower === '/checkin' || input === 'menu:checkin':
      return startCheckin(ctx, msg);

    case lower === '/avaliacao' || input === 'menu:assessment':
      return startPhotoAssessment(ctx, msg);

    case lower === '/refeicao' || input === 'menu:meal':
      return startMealPhoto(ctx, msg);

    case lower === '/segundaopiniao' || input === 'menu:opinion':
      return startSecondOpinion(ctx, msg);

    case lower === '/ajustar' || input === 'menu:adjust':
      return startAdjustment(ctx, msg);

    case lower === '/dieta' || input === 'menu:diet':
      return showPlan(ctx, 'diet');

    case lower === '/treino' || input === 'menu:workout':
      return showPlan(ctx, 'workout');

    case lower === '/progresso' || input === 'menu:progress':
      return showProgress(ctx);

    case lower === '/habitos' || input === 'menu:habits':
      return showHabits(ctx);

    case lower === '/relatorio' || input === 'menu:report':
      return showReport(ctx);

    case lower === '/resumo' || input === 'menu:summary':
      return aiSummary(ctx, operationId);

    case input === 'ai:diet':
      return generateAiPlan(ctx, 'diet', operationId);

    case input === 'ai:workout':
      return generateAiPlan(ctx, 'workout', operationId);

    case input.startsWith('plan:accept:'):
      return acceptAiPlan(ctx, input.slice('plan:accept:'.length));

    case lower === '/perfil' || input === 'menu:profile':
      return showProfile(ctx);

    case lower === '/planos' || input === 'menu:products':
      return showProducts(ctx);

    case lower === '/assinatura' || input === 'menu:subscription':
      return manageSubscription(ctx);

    case input.startsWith('buy:'):
      return startCheckout(ctx, input.slice('buy:'.length));

    case /^\/convite\b/i.test(input):
      return redeemStudentInvite(ctx, input);

    case lower === '/apagar' || input === 'menu:delete':
      return confirmDeletion();

    case input === 'delete:confirm':
      return deleteMyData(ctx, msg);

    case lower === '/ajuda' || lower === '/help' || input === 'menu:help':
      return [helpText(ctx)];

    default:
      return [
        {
          text:
            'Não entendi. Toca num dos botões ou manda /menu para ver o que dá para fazer.',
          parseMode: 'plain',
        },
        mainMenu(ctx),
      ];
  }
}

// -----------------------------------------------------------------------------
// Fotos de progresso
// -----------------------------------------------------------------------------

/**
 * Áudio do aluno: baixa, transcreve com Whisper e roteia o texto como se
 * tivesse sido digitado. Se a transcrição for vazia ou o provedor estiver
 * fora, responde com instruções em vez de "não entendi".
 */
async function handleAudioCommand(
  ctx: StudentContext,
  msg: InboundMessage,
  operationId?: string,
): Promise<OutboundMessage[]> {
  const media = msg.media!;
  const { buffer, mime } = await downloadMedia(msg.channel, media.providerId);

  const durationSeconds = media.durationSeconds ?? 60;
  const minutes = Math.max(1, Math.ceil(durationSeconds / 60));

  let text: string;
  try {
    const result = await withWhisperReservation({
      studentId: ctx.student.id,
      minutes,
operationId: operationId ?? `voice:${msg.channel}:${msg.externalId}:${Date.now()}`,
      audio: { audio: buffer, mimeType: mime ?? 'audio/ogg', durationSeconds },
    });
    text = result.text;
  } catch (err) {
    if (err instanceof WhisperNotConfiguredError) {
      return [{ text: 'Ainda não aceito mensagens de voz por aqui. Manda um texto.', parseMode: 'plain' }];
    }
    logger.error({ err, studentId: ctx.student.id }, 'falha ao transcrever áudio');
    return [{ text: 'Não consegui entender o áudio agora. Tenta de novo ou manda um texto.', parseMode: 'plain' }];
  }

  if (!text.trim()) {
    return [{ text: 'Não entendi o que você falou. Tenta de novo ou manda um texto.', parseMode: 'plain' }];
  }

  logger.info({ studentId: ctx.student.id }, 'áudio transcrito e roteado');
  return route(ctx, { ...msg, text, media: undefined }, text, operationId);
}

async function handleProgressPhoto(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  const media = msg.media!;

  const path = await storeProgressPhoto(ctx.student.id, msg.channel, media.providerId);
  const total = await attachPhotoToToday(ctx.student.id, path);

  logger.info({ studentId: ctx.student.id, total }, 'foto de progresso guardada');

  const messages: OutboundMessage[] = [
    {
      text:
        total === 1
          ? '📸 Foto de progresso guardada! Ela fica visível só para você e para seu profissional.'
          : `📸 Guardada — ${total} fotos registradas hoje.`,
      parseMode: 'plain',
    },
  ];

  // Aproveita o momento: quem manda foto costuma estar disposto a pesar.
  const today = todayInTimezone(ctx.student.timezone);
  const { data: hasCheckin } = await db
    .from('checkins')
    .select('id')
    .eq('student_id', ctx.student.id)
    .eq('reference_date', today)
    .maybeSingle();

  if (!hasCheckin) {
    messages.push({
      text: 'Quer registrar o peso de hoje também?',
      parseMode: 'plain',
      buttons: [
        { label: '⚖️ Registrar peso', data: 'menu:weight' },
        { label: '✅ Fazer check-in', data: 'menu:checkin' },
      ],
    });
  }

  return messages;
}

// -----------------------------------------------------------------------------
// Coach no bot
// -----------------------------------------------------------------------------

/**
 * Conecta o chat de um profissional ao perfil de coach dele.
 *
 * O código vem do painel e vale uma vez só. Sem isso o coach não teria como
 * receber aviso de check-in dos alunos pelo mesmo canal que eles usam.
 */
async function linkCoachAccount(
  msg: InboundMessage,
  input: string,
): Promise<OutboundMessage[]> {
  const code = input.replace(/^\/vincular\s*/i, '').trim();

  if (!code) {
    return [
      {
        text:
          'Para conectar sua conta de profissional, mande:\n\n`/vincular SEUCODIGO`\n\n' +
          'O código está no painel, em *Alunos → Conectar meu chat*.',
        parseMode: 'markdown',
      },
    ];
  }

  const invite = await findOpenInvite(code);
  if (!invite || invite.kind !== 'coach_link') {
    return [{ text: 'Esse código não é válido ou já foi usado. Gere outro no painel.', parseMode: 'plain' }];
  }

  const claimed = await redeemInvite(invite.id, null);
  if (!claimed) {
    return [{ text: 'Esse código acabou de ser usado. Gere outro no painel.', parseMode: 'plain' }];
  }

  const coach = await getCoach(invite.coach_id);
  await linkCoachChannel(coach.id, msg.channel, msg.externalId, msg.displayName);

  logger.info({ coachId: coach.id, channel: msg.channel }, 'coach vinculou o chat');

  return [
    {
      text:
        `✅ Pronto, ${coach.full_name}! Seu chat está conectado.\n\n` +
        'A partir de agora você recebe aqui os avisos dos seus alunos. ' +
        'Manda /alunos para ver quem precisa de atenção.',
      parseMode: 'plain',
    },
  ];
}

/**
 * Menu do coach. Deliberadamente enxuto: prescrever é trabalho de painel, com
 * tela grande. Pelo chat o profissional acompanha e reage.
 */
async function handleCoachMessage(
  coach: Coach,
  msg: InboundMessage,
  input: string,
): Promise<OutboundMessage[]> {
  const lower = input.toLowerCase();

  await db
    .from('coach_channels')
    .update({ last_inbound_at: new Date().toISOString() })
    .eq('kind', msg.channel)
    .eq('external_id', msg.externalId);

  if (lower === '/alunos' || input === 'coach:students') {
    const students = await listStudentsOfCoach(coach.id);
    const active = students.filter((s) => s.status === 'active');

    if (students.length === 0) {
      return [
        {
          text:
            'Você ainda não tem alunos. Gere um convite no painel, em ' +
            '*Alunos → Convidar aluno*, e mande o código para a pessoa.',
          parseMode: 'markdown',
        },
      ];
    }

    // Quem está sem check-in há mais de 3 dias — a pergunta que o coach faz.
    const checkins = unwrap<{ student_id: string; reference_date: string }[]>(
      await db
        .from('checkins')
        .select('student_id, reference_date')
        .in('student_id', students.map((s) => s.id))
        .order('reference_date', { ascending: false }),
    );

    const lastByStudent = new Map<string, string>();
    for (const c of checkins) {
      if (!lastByStudent.has(c.student_id)) lastByStudent.set(c.student_id, c.reference_date);
    }

    const threshold = Date.now() - 3 * 86_400_000;
    const stale = active.filter((s) => {
      const last = lastByStudent.get(s.id);
      return !last || new Date(last).getTime() < threshold;
    });

    const lines = [
      `👥 *${active.length}* ${active.length === 1 ? 'aluno ativo' : 'alunos ativos'} de ${students.length}`,
      '',
    ];

    if (stale.length === 0) {
      lines.push('✅ Todo mundo em dia com os check-ins.');
    } else {
      lines.push(`⚠️ *${stale.length} sem check-in há 3+ dias:*`);
      lines.push(...stale.slice(0, 15).map((s) => `• ${s.full_name ?? 'Sem nome'}`));
      if (stale.length > 15) lines.push(`_…e mais ${stale.length - 15}._`);
    }

    return [{ text: lines.join('\n'), parseMode: 'markdown' }];
  }

  if (lower === '/pendentes' || input === 'coach:review') {
    const students = await listStudentsOfCoach(coach.id);
    if (students.length === 0) return [{ text: 'Você ainda não tem alunos.', parseMode: 'plain' }];

    const pending = unwrap<{ id: string; title: string; kind: string; student_id: string }[]>(
      await db
        .from('plans')
        .select('id, title, kind, student_id')
        .in('student_id', students.map((s) => s.id))
        .eq('status', 'pending_review'),
    );

    if (pending.length === 0) {
      return [{ text: '✅ Nenhum rascunho de IA aguardando revisão.', parseMode: 'plain' }];
    }

    const nameById = new Map(students.map((s) => [s.id, s.full_name]));
    return [
      {
        text: [
          `📝 *${pending.length}* ${pending.length === 1 ? 'rascunho aguardando' : 'rascunhos aguardando'} revisão:`,
          '',
          ...pending.map(
            (p) => `• ${nameById.get(p.student_id) ?? 'Aluno'} — ${p.kind === 'diet' ? 'dieta' : 'treino'}`,
          ),
          '',
          '_Aprove no painel, em Revisão de IA._',
        ].join('\n'),
        parseMode: 'markdown',
      },
    ];
  }

  return [
    {
      text: [
        `*${PRODUCT_DISPLAY_NAME}* — olá, ${coach.full_name}!`,
        '',
        '*' + PRODUCT_DISPLAY_NAME + ' — comandos*',
        '/alunos — quem precisa de atenção',
        '/pendentes — rascunhos de IA para revisar',
        '',
        '_Para prescrever e ver relatórios completos, use o painel._',
      ].join('\n'),
      parseMode: 'markdown',
      buttons: [
        { label: '👥 Meus alunos', data: 'coach:students' },
        { label: '📝 Pendentes', data: 'coach:review' },
      ],
    },
  ];
}

// -----------------------------------------------------------------------------
// Convite de aluno, planos e exclusão
// -----------------------------------------------------------------------------

/**
 * Resgate do convite que vincula o aluno a um professor.
 *
 * É o único caminho para o perfil 'coached'. A partir daqui o bot passa a
 * negar geração e edição de plano para essa pessoa.
 */
async function redeemStudentInvite(
  ctx: StudentContext,
  input: string,
): Promise<OutboundMessage[]> {
  const code = input.replace(/^\/convite\s*/i, '').trim();

  if (!code) {
    return [
      {
        text:
          'Se seu professor te passou um código, manda assim:\n\n`/convite CODIGO`',
        parseMode: 'markdown',
      },
    ];
  }

  if (ctx.student.coach_id) {
    return [
      {
        text: `Você já está vinculado a ${ctx.coach?.full_name ?? 'um professor'}.`,
        parseMode: 'plain',
      },
    ];
  }

  const invite = await findOpenInvite(code);
  if (!invite || invite.kind !== 'student_invite') {
    return [
      { text: 'Esse código não é válido ou já foi usado. Peça outro ao seu professor.', parseMode: 'plain' },
    ];
  }

  // Vincula primeiro: se o limite de vagas do coach estourar, o código
  // continua aberto para ele usar depois de liberar espaço.
  await attachStudentToCoach(ctx.student.id, invite.coach_id);
  await redeemInvite(invite.id, ctx.student.id);

  const coach = await getCoach(invite.coach_id);
  logger.info({ studentId: ctx.student.id, coachId: coach.id }, 'aluno vinculado a coach');

  const messages: OutboundMessage[] = [
    {
      text:
        `✅ Pronto! Agora você é acompanhado por *${coach.full_name}*` +
        `${coach.professional_reg ? ` (${coach.professional_reg})` : ''}.\n\n` +
        'Sua dieta e seu treino passam a ser prescritos por ele. ' +
        'Aqui você consulta tudo e faz seus check-ins.',
      parseMode: 'markdown',
    },
  ];

  const anamnesis = await getLatestAnamnesis(ctx.student.id);
  if (!anamnesis?.completed_at) {
    messages.push({
      text: 'Para ele te acompanhar bem, o próximo passo é a anamnese.',
      parseMode: 'plain',
      buttons: [{ label: '📋 Fazer anamnese', data: 'menu:anamnesis' }],
    });
  }

  return messages;
}

/**
 * Mostra os dados cadastrais e o que falta.
 *
 * A geração por IA aponta para cá quando falta peso, altura, nascimento ou
 * sexo — todos coletados na anamnese. Por isso o caminho de correção é refazer
 * a anamnese, e não um segundo formulário que gravaria os mesmos campos.
 */
async function showProfile(ctx: StudentContext): Promise<OutboundMessage[]> {
  const anamnesis = await getLatestAnamnesis(ctx.student.id);
  const s = ctx.student;

  const missing: string[] = [];
  if (!s.full_name) missing.push('nome');
  if (!s.birth_date) missing.push('data de nascimento');
  if (!s.sex) missing.push('sexo biológico');
  if (!s.height_cm) missing.push('altura');
  if (!anamnesis?.weight_kg) missing.push('peso');

  const sexLabel = s.sex
    ? { female: 'feminino', male: 'masculino', other: 'não informado' }[s.sex]
    : '—';

  const lines = [
    '*Seus dados*',
    '',
    `Nome: ${s.full_name ?? '—'}`,
    `Nascimento: ${s.birth_date ? s.birth_date.split('-').reverse().join('/') : '—'}`,
    `Sexo: ${sexLabel}`,
    `Altura: ${s.height_cm ? `${s.height_cm} cm` : '—'}`,
    `Peso: ${anamnesis?.weight_kg ? `${anamnesis.weight_kg} kg` : '—'}`,
    '',
    `Perfil: ${
      { basic: 'Assistente Básico', ai: 'Assistente com IA', coached: 'Com professor' }[s.profile]
    }`,
  ];

  if (ctx.coach) lines.push(`Professor: ${ctx.coach.full_name}`);

  if (missing.length) {
    lines.push('', `⚠️ Falta: ${missing.join(', ')}.`);
    lines.push('Refazer a anamnese completa esses dados.');
  }

  return [
    {
      text: lines.join('\n'),
      parseMode: 'markdown',
      buttons: [
        { label: '📋 Refazer anamnese', data: 'menu:anamnesis' },
        { label: '⚖️ Atualizar peso', data: 'menu:weight' },
      ],
    },
  ];
}

/**
 * Abre o portal da Stripe para o aluno ver faturas, trocar o cartão ou
 * cancelar sozinho — sem precisar falar com ninguém.
 */
async function manageSubscription(ctx: StudentContext): Promise<OutboundMessage[]> {
  if (ctx.student.profile === 'coached') {
    return [
      {
        text: `Sua assinatura é gerida por ${ctx.coach?.full_name ?? 'seu professor'}.`,
        parseMode: 'plain',
      },
    ];
  }

  const url = await buildPortalLink(ctx.student.id);
  if (!url) {
    return [
      {
        text: 'Não encontrei uma assinatura ativa no seu cadastro. Manda /planos para assinar.',
        parseMode: 'plain',
      },
    ];
  }

  return [
    {
      text:
        'Aqui você vê suas faturas, troca o cartão ou cancela quando quiser:\n\n' +
        `${url}\n\n` +
        'O link vale por alguns minutos.',
      parseMode: 'plain',
    },
  ];
}

async function showProducts(ctx: StudentContext): Promise<OutboundMessage[]> {
  if (ctx.student.profile === 'coached') {
    return [
      {
        text:
          `Você é acompanhado por ${ctx.coach?.full_name ?? 'um professor'} — ` +
          'a assinatura fica por conta dele, você não precisa pagar nada aqui.',
        parseMode: 'plain',
      },
    ];
  }

  const products = await listStudentProducts();
  if (products.length === 0) {
    return [{ text: 'Ainda não há planos disponíveis. Volte em breve.', parseMode: 'plain' }];
  }

  const lines = ['*Planos disponíveis*', ''];
  for (const p of products) {
    const current = p.grants_profile === ctx.student.profile ? '  ✅ _seu plano atual_' : '';
    lines.push(`*${p.name}* — ${formatPrice(p.amount_cents, p.currency)}/mês${current}`);
    if (p.description) lines.push(`_${p.description}_`);
    lines.push('');
  }

  const buyable = products.filter((p) => p.grants_profile !== ctx.student.profile);

  return [
    {
      text: lines.join('\n'),
      parseMode: 'markdown',
      buttons: buyable.map((p) => ({ label: `Assinar ${p.name}`, data: `buy:${p.code}` })),
    },
  ];
}

async function startCheckout(
  ctx: StudentContext,
  productCode: string,
): Promise<OutboundMessage[]> {
  const url = await buildCheckoutLink(ctx.student, productCode);
  return [
    {
      text:
        'Segue o link seguro para concluir a assinatura:\n\n' +
        `${url}\n\n` +
        'O pagamento é processado pela Stripe — eu não tenho acesso aos dados do seu cartão. ' +
        'Assim que confirmar, seu acesso é liberado automaticamente.',
      parseMode: 'plain',
    },
  ];
}

/** Confirmação em duas etapas: exclusão de dados de saúde não é reversível. */
function confirmDeletion(): OutboundMessage[] {
  return [
    {
      text: [
        '⚠️ *Excluir todos os seus dados*',
        '',
        'Isso apaga em definitivo:',
        '• sua anamnese',
        '• seu histórico de peso e medidas',
        '• todos os seus check-ins',
        '• suas dietas e treinos',
        '',
        '*Não tem como desfazer.*',
        '',
        'Seu histórico de pagamentos é mantido sem vínculo com você, ' +
          'porque a legislação fiscal exige essa guarda.',
        '',
        'Tem certeza?',
      ].join('\n'),
      parseMode: 'markdown',
      buttons: [
        { label: 'Sim, apagar tudo', data: 'delete:confirm' },
        { label: 'Cancelar', data: 'menu:main' },
      ],
    },
  ];
}

async function deleteMyData(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  // Os arquivos do Storage não caem por cascata do banco. Precisam sair antes,
  // senão a foto de progresso sobreviveria ao pedido de exclusão — que é
  // exatamente o que a LGPD não permite.
  await deleteAllPhotos(ctx.student.id);

  const { error } = await db.rpc('delete_student_data', { p_student_id: ctx.student.id });
  if (error) throw new Error(`falha ao excluir dados: ${error.message}`);

  await clearState(msg.channel, msg.externalId);
  logger.info({ studentId: ctx.student.id }, 'dados do aluno excluídos a pedido');

  return [
    {
      text:
        '✅ Seus dados foram apagados.\n\n' +
        'Obrigado por ter usado o serviço. Se um dia quiser voltar, ' +
        'é só mandar /start — começamos do zero.',
      parseMode: 'plain',
    },
  ];
}

// -----------------------------------------------------------------------------
// Boas-vindas e menu
// -----------------------------------------------------------------------------

function welcome(): OutboundMessage[] {
  return [
    {
      text: [
        '👋 Olá! Sou o assistente da Cadia.',
        '',
        'Comigo você registra peso e medidas, faz check-in do dia e consulta',
        'sua dieta e seu treino — tudo por aqui mesmo.',
        '',
        '*Antes de começar, o mais importante:*',
        'Eu não sou médico, nutricionista nem educador físico, e nada do que eu',
        'mostrar aqui substitui uma consulta. Se você tem alguma condição de',
        'saúde, procure um profissional antes de mudar dieta ou treino.',
        '',
        'Seus dados ficam guardados de forma privada e são usados só para o seu',
        'acompanhamento. Você pode pedir exclusão a qualquer momento com /apagar.',
        '',
        'Topa seguir?',
      ].join('\n'),
      parseMode: 'markdown',
      buttons: [{ label: 'Aceito, vamos lá', data: 'accept:terms' }],
    },
  ];
}

function mainMenu(ctx: StudentContext): OutboundMessage {
  const isCoached = ctx.student.profile === 'coached';
  const buttons = [
    { label: '✅ Check-in', data: 'menu:checkin' },
    { label: '⚖️ Peso', data: 'menu:weight' },
    { label: '📏 Medidas', data: 'menu:measures' },
    { label: '🤖 Avaliação por foto', data: 'menu:assessment' },
    { label: '🍽️ Refeição por foto', data: 'menu:meal' },
    { label: '🧠 Segunda opinião', data: 'menu:opinion' },
    { label: '🔄 Coach IA', data: 'menu:adjust' },
    { label: '🥗 Minha dieta', data: 'menu:diet' },
    { label: '🏋️ Meu treino', data: 'menu:workout' },
    { label: '📊 Progresso', data: 'menu:progress' },
    { label: '📄 Relatório PDF', data: 'menu:report' },
    { label: '💪 Hábitos', data: 'menu:habits' },
  ];

  const header = isCoached
    ? `Você é acompanhado por *${ctx.coach?.full_name ?? 'seu professor'}*.`
    : 'O que você quer fazer?';

  return { text: `*${PRODUCT_DISPLAY_NAME}* — ${header}\n\nEscolha uma opção:`, parseMode: 'markdown', buttons };
}

function helpText(ctx: StudentContext): OutboundMessage {
  const lines = [
    '*' + PRODUCT_DISPLAY_NAME + ' — comandos*',
    '/menu — abre o menu',
    '/checkin — check-in do dia',
    '/peso — registrar peso',
    '/medidas — registrar medidas',
    '/avaliacao — avaliação corporal por foto',
    '/refeicao — análise de refeição por foto',
    '/segundaopiniao — segunda opinião sobre seu plano',
    '/ajustar — Coach IA: nova proposta de dieta/treino ajustada aos seus registros',
    '/dieta — ver sua dieta',
    '/treino — ver seu treino',
    '/progresso — seu resumo de progresso',
    '/relatorio — gerar relatório em PDF do seu progresso',
    '/habitos — sua sequência de check-in, treino e água',
    '/anamnese — refazer a anamnese',
    '/perfil — ver seus dados cadastrais',
    '/cancelar — sair de um fluxo',
    '/apagar — excluir seus dados',
  ];

  if (ctx.student.profile === 'coached') {
    lines.push('', '_Sua dieta e seu treino são prescritos pelo seu professor._');
  } else {
    lines.push('/planos — ver e assinar planos');
    lines.push('/assinatura — faturas, cartão e cancelamento');
    lines.push('/convite — entrar com o código de um professor');
  }

  return { text: lines.join('\n'), parseMode: 'markdown' };
}

// -----------------------------------------------------------------------------
// Anamnese
// -----------------------------------------------------------------------------

async function startAnamnesis(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  if (!ctx.student.terms_accepted_at) {
    return welcome();
  }

  const first = nextStep({});
  if (!first) return [{ text: 'Questionário indisponível.', parseMode: 'plain' }];

  await setState(msg.channel, msg.externalId, `anamnesis.${first.id}`, { answers: {} });

  return [
    {
      text: [
        '📋 *Anamnese*',
        '',
        'São ~15 perguntas rápidas. Elas são a base de tudo: sem elas eu não',
        'consigo montar nada seguro, e seu professor não tem contexto.',
        '',
        'Pode responder com calma. Se quiser parar, manda /cancelar.',
      ].join('\n'),
      parseMode: 'markdown',
    },
    askStep(first.id),
  ];
}

function askStep(stepId: string): OutboundMessage {
  const step = stepById(stepId)!;
  return {
    text: `${step.prompt}\n${progressLabel(stepId)}`,
    parseMode: 'markdown',
    buttons: step.buttons,
  };
}

async function continueAnamnesis(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepId: string,
  draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  const step = stepById(stepId);
  if (!step) {
    await clearState(msg.channel, msg.externalId);
    return [{ text: 'Perdi o fio da meada. Manda /anamnese para recomeçar.', parseMode: 'plain' }];
  }

  const answers = (draft.answers ?? {}) as Record<string, AnswerValue>;
  const parsed = step.parse(input);

  if ('error' in parsed) {
    return [
      { text: `${parsed.error}${step.hint ? `\n_${step.hint}_` : ''}`, parseMode: 'markdown', buttons: step.buttons },
    ];
  }

  answers[step.id] = parsed.value;
  const following = nextStep(answers, step.id);

  if (following) {
    await setState(msg.channel, msg.externalId, `anamnesis.${following.id}`, { answers });
    return [askStep(following.id)];
  }

  await finishAnamnesis(ctx, answers);
  await clearState(msg.channel, msg.externalId);

  const refreshed = await findStudentByChannel(msg.channel, msg.externalId);
  return completionMessages(refreshed ?? ctx);
}

async function finishAnamnesis(
  ctx: StudentContext,
  answers: Record<string, AnswerValue>,
): Promise<void> {
  const { studentPatch, anamnesisColumns, raw } = splitAnswers(answers);

  if (Object.keys(studentPatch).length) {
    await updateStudent(ctx.student.id, studentPatch as never);
  }

  const previous = await getLatestAnamnesis(ctx.student.id);
  unwrap(
    await db
      .from('anamneses')
      .insert({
        student_id: ctx.student.id,
        version: (previous?.version ?? 0) + 1,
        answers: raw,
        ...anamnesisColumns,
        completed_at: new Date().toISOString(),
      })
      .select('id')
      .single(),
  );

  await updateStudent(ctx.student.id, { status: 'active' });

  // Aluno recém-ativado entra na corrente de lembretes.
  void scheduleNextCheckinReminder(ctx.student.id, ctx.student.timezone).catch((err) =>
    logger.warn({ err, studentId: ctx.student.id }, 'não consegui agendar o lembrete'),
  );

  // O peso da anamnese vira o primeiro ponto da série histórica — senão o
  // gráfico de progresso começaria vazio até o primeiro /peso.
  const weight = anamnesisColumns.weight_kg;
  if (typeof weight === 'number') {
    await recordMeasurement({ studentId: ctx.student.id, weightKg: weight });
  }
}

function completionMessages(ctx: StudentContext): OutboundMessage[] {
  const done: OutboundMessage = {
    text: '✅ *Anamnese concluída!* Obrigado — isso muda tudo na qualidade do acompanhamento.',
    parseMode: 'markdown',
  };

  if (ctx.student.profile === 'coached') {
    return [
      done,
      {
        text: `Avisei ${ctx.coach?.full_name ?? 'seu professor'}. Assim que a prescrição estiver pronta, você recebe por aqui.`,
        parseMode: 'plain',
      },
      mainMenu(ctx),
    ];
  }

  if (ctx.student.profile === 'ai' && features.ai) {
    return [
      done,
      {
        text: 'Quer que eu monte uma sugestão de dieta ou de treino agora?',
        parseMode: 'plain',
        buttons: [
          { label: '🥗 Sugerir dieta', data: 'ai:diet' },
          { label: '🏋️ Sugerir treino', data: 'ai:workout' },
          { label: 'Agora não', data: 'menu:main' },
        ],
      },
    ];
  }

  return [done, mainMenu(ctx)];
}

// -----------------------------------------------------------------------------
// Peso, medidas e check-in
// -----------------------------------------------------------------------------

async function continueFlow(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  step: string,
  draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  if (step.startsWith('anamnesis.')) {
    return continueAnamnesis(ctx, msg, input, step.slice('anamnesis.'.length), draft);
  }
  if (step.startsWith('measure.')) {
    return continueMeasure(ctx, msg, input, step.slice('measure.'.length), draft);
  }
  if (step.startsWith('checkin.')) {
    return continueCheckin(ctx, msg, input, step.slice('checkin.'.length), draft);
  }
  if (step.startsWith('skinfold.')) {
    return continueSkinfold(ctx, msg, input, step.slice('skinfold.'.length), draft);
  }
  if (step.startsWith('photo.assess')) {
    return continuePhotoAssessment(ctx, msg, input, step.slice('photo.assess.'.length), draft);
  }
  if (step.startsWith('meal.')) {
    return continueMealPhoto(ctx, msg);
  }
  if (step.startsWith('opinion.')) {
    return continueSecondOpinion(ctx, msg, input, step.slice('opinion.'.length), draft);
  }
  if (step.startsWith('adapt.')) {
    return continueAdjustment(ctx, msg, input, step.slice('adapt.'.length), draft);
  }

  await clearState(msg.channel, msg.externalId);
  return [mainMenu(ctx)];
}

/** Ordem das perguntas de medida; cada uma é opcional via "pular". */
const MEASURE_SEQUENCE = [
  { key: 'weight', label: 'peso', unit: 'kg', column: 'weightKg', min: 25, max: 400 },
  { key: 'chest', label: 'peito', unit: 'cm', column: 'chestCm', min: 30, max: 250 },
  { key: 'waist', label: 'cintura', unit: 'cm', column: 'waistCm', min: 30, max: 250 },
  { key: 'hip', label: 'quadril', unit: 'cm', column: 'hipCm', min: 30, max: 250 },
  { key: 'arm_left_relaxed', label: 'braço esquerdo relaxado', unit: 'cm', column: 'armLeftRelaxedCm', min: 10, max: 100 },
  { key: 'arm_left_contracted', label: 'braço esquerdo contraído', unit: 'cm', column: 'armLeftContractedCm', min: 10, max: 100 },
  { key: 'arm_right_relaxed', label: 'braço direito relaxado', unit: 'cm', column: 'armRightRelaxedCm', min: 10, max: 100 },
  { key: 'arm_right_contracted', label: 'braço direito contraído', unit: 'cm', column: 'armRightContractedCm', min: 10, max: 100 },
  { key: 'forearm_left', label: 'antebraço esquerdo', unit: 'cm', column: 'forearmLeftCm', min: 10, max: 100 },
  { key: 'forearm_right', label: 'antebraço direito', unit: 'cm', column: 'forearmRightCm', min: 10, max: 100 },
  { key: 'thigh_left', label: 'quadríceps esquerdo', unit: 'cm', column: 'thighLeftCm', min: 20, max: 150 },
  { key: 'thigh_right', label: 'quadríceps direito', unit: 'cm', column: 'thighRightCm', min: 20, max: 150 },
  { key: 'calf_left', label: 'panturrilha esquerda', unit: 'cm', column: 'calfLeftCm', min: 20, max: 100 },
  { key: 'calf_right', label: 'panturrilha direita', unit: 'cm', column: 'calfRightCm', min: 20, max: 100 },
] as const;

const SKINFOLD_SEQUENCE = [
  { key: 'chest', label: 'peitoral', column: 'chestMm' },
  { key: 'midaxillary', label: 'axilar média', column: 'midaxillaryMm' },
  { key: 'triceps', label: 'tríceps', column: 'tricepsMm' },
  { key: 'subscapular', label: 'subescapular', column: 'subscapularMm' },
  { key: 'abdominal', label: 'abdominal', column: 'abdominalMm' },
  { key: 'suprailiac', label: 'supra-ilíaca', column: 'suprailiacMm' },
  { key: 'thigh', label: 'quadríceps (site da coxa)', column: 'thighMm' },
] as const;

function measurementChoice(): OutboundMessage {
  return {
    text: 'O que você quer registrar?',
    parseMode: 'plain',
    buttons: [
      { label: '📏 Medidas antropométricas', data: 'measure:anthropometric' },
      { label: '📐 Dobras subcutâneas (Pollock 7)', data: 'measure:skinfolds' },
    ],
  };
}

async function startAnthropometric(
  _ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  const first = MEASURE_SEQUENCE[1]!;
  await setState(msg.channel, msg.externalId, `measure.${first.key}`, { onlyWeight: false });
  return [
    {
      text: '📏 *Medidas antropométricas*\n\nVamos registrar em centímetros. Cada item pode ser pulado.',
      parseMode: 'markdown',
    },
    measurePrompt(first),
  ];
}

function measurePrompt(step: (typeof MEASURE_SEQUENCE)[number]): OutboundMessage {
  return {
    text: `Informe ${step.label} em ${step.unit}:`,
    parseMode: 'plain',
    buttons: [{ label: 'Pular', data: 'measure:skip' }],
  };
}

function parseStrictMeasurementNumber(input: string): number | null {
  const normalized = input.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

async function continueMeasure(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepKey: string,
  draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  const index = MEASURE_SEQUENCE.findIndex((m) => m.key === stepKey);
  if (index === -1) {
    await clearState(msg.channel, msg.externalId);
    return [mainMenu(ctx)];
  }

  const current = MEASURE_SEQUENCE[index]!;
  const values = (draft.values ?? {}) as Record<string, number>;
  const skipped = input === 'measure:skip' || ['pular', 'skip', '-', 'nao', 'não'].includes(input.trim().toLowerCase());

  if (!skipped) {
    const n = parseStrictMeasurementNumber(input);
    if (n === null || n < current.min || n > current.max) {
      return [
        {
          text: `Preciso de um número entre ${current.min} e ${current.max} para ${current.label}, ou *pular*.`,
          parseMode: 'markdown',
          buttons: [{ label: 'Pular', data: 'measure:skip' }],
        },
      ];
    }
    values[current.column] = Number(n.toFixed(1));
  }

  // Fluxo /peso pergunta só o peso e encerra.
  const onlyWeight = stepKey === 'weight' && draft.onlyWeight !== false;
  const next = onlyWeight ? undefined : MEASURE_SEQUENCE[index + 1];

  if (next) {
    await setState(msg.channel, msg.externalId, `measure.${next.key}`, { values, onlyWeight: false });
    return [measurePrompt(next)];
  }

  await clearState(msg.channel, msg.externalId);

  if (Object.keys(values).length === 0) {
    return [{ text: 'Não registrei nada dessa vez.', parseMode: 'plain' }, mainMenu(ctx)];
  }

  const measurement = await recordMeasurement({ studentId: ctx.student.id, ...values });

  const summary = Object.entries(values)
    .map(([col, v]) => {
      const meta = MEASURE_SEQUENCE.find((m) => m.column === col)!;
      return `${meta.label}: ${v} ${meta.unit}`;
    })
    .join(' · ');

  return [
    { text: `✅ Registrado — ${summary}`, parseMode: 'plain' },
    ...(await weightFeedback(ctx)),
    {
      text: 'Também quer registrar as 7 dobras cutâneas de Pollock?',
      parseMode: 'plain',
      buttons: [{ label: '📐 Registrar Pollock 7', data: `measure:skinfolds:${measurement.id}` }],
    },
  ];
}

async function startSkinfolds(
  ctx: StudentContext,
  msg: InboundMessage,
  measurementId?: string,
): Promise<OutboundMessage[]> {
  const first = SKINFOLD_SEQUENCE[0]!;
  await setState(msg.channel, msg.externalId, `skinfold.${first.key}`, {
    values: {},
    measurementId: measurementId ?? null,
  });

  return [
    {
      text: [
        '📐 *Pollock 7*',
        '',
        'Registre cada dobra em milímetros, usando o adipômetro. ' +
          'A avaliação é opcional e o percentual só é calculado quando sexo e idade estão disponíveis.',
      ].join('\n'),
      parseMode: 'markdown',
    },
    askSkinfold(first.key),
  ];
}

function askSkinfold(stepKey: string): OutboundMessage {
  const step = SKINFOLD_SEQUENCE.find((item) => item.key === stepKey)!;
  return {
    text: `${step.label}: quantos milímetros?`,
    parseMode: 'plain',
    buttons: [{ label: 'Pular', data: 'measure:skip' }],
  };
}

async function continueSkinfold(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepKey: string,
  draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  if (input === 'measure:skip' || ['pular', 'skip'].includes(input.trim().toLowerCase())) {
    await clearState(msg.channel, msg.externalId);
    return [
      { text: 'Avaliação Pollock 7 pulada. Nenhuma dobra foi salva.', parseMode: 'plain' },
      mainMenu(ctx),
    ];
  }

  const index = SKINFOLD_SEQUENCE.findIndex((item) => item.key === stepKey);
  if (index === -1) {
    await clearState(msg.channel, msg.externalId);
    return [mainMenu(ctx)];
  }

  const current = SKINFOLD_SEQUENCE[index]!;
  const values = (draft.values ?? {}) as Record<string, number>;
  const n = parseStrictMeasurementNumber(input);
  if (n === null || n < 1 || n > 100) {
    return [
      {
        text: 'Informe somente um número entre 1 e 100 mm.',
        parseMode: 'plain',
        buttons: [{ label: 'Pular', data: 'measure:skip' }],
      },
    ];
  }
  values[current.column] = Number(n.toFixed(1));

  const next = SKINFOLD_SEQUENCE[index + 1];
  if (next) {
    await setState(msg.channel, msg.externalId, `skinfold.${next.key}`, {
      values,
      measurementId: draft.measurementId ?? null,
    });
    return [askSkinfold(next.key)];
  }

  await clearState(msg.channel, msg.externalId);

  const assessment = await recordSkinfoldAssessment({
    studentId: ctx.student.id,
    measurementId: typeof draft.measurementId === 'string' ? draft.measurementId : null,
    chestMm: values.chestMm!,
    midaxillaryMm: values.midaxillaryMm!,
    tricepsMm: values.tricepsMm!,
    subscapularMm: values.subscapularMm!,
    abdominalMm: values.abdominalMm!,
    suprailiacMm: values.suprailiacMm!,
    thighMm: values.thighMm!,
    ageYears: ageAtDate(ctx.student.birth_date),
    sex: ctx.student.sex,
  });

  const result = assessment.estimated_body_fat_pct !== null
    ? ` Percentual estimado de gordura: ${assessment.estimated_body_fat_pct}%.`
    : ' Percentual não calculado: faltam sexo feminino/masculino ou idade válida.';

  return [
    { text: `✅ Dobras Pollock 7 registradas.${result}`, parseMode: 'plain' },
    mainMenu(ctx),
  ];
}

/** Compara com o registro anterior para dar retorno em vez de só confirmar. */
async function weightFeedback(ctx: StudentContext): Promise<OutboundMessage[]> {
  const history = await listMeasurements(ctx.student.id, 2);
  const [latest, previous] = history;
  if (!latest?.weight_kg || !previous?.weight_kg) return [];

  const delta = Number((latest.weight_kg - previous.weight_kg).toFixed(1));
  if (delta === 0) return [{ text: 'Mesmo peso do último registro.', parseMode: 'plain' }];

  const arrow = delta > 0 ? '📈' : '📉';
  return [
    {
      text: `${arrow} ${delta > 0 ? '+' : ''}${delta} kg desde o último registro.`,
      parseMode: 'plain',
    },
  ];
}

// -----------------------------------------------------------------------------
// Avaliação corporal por foto
// -----------------------------------------------------------------------------

const PHOTO_ASSESS_LABELS: Readonly<Record<string, string>> = {
  frente: 'de frente',
  lado: 'de lado',
  costas: 'de costas',
  extra: 'extra',
};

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
async function startPhotoAssessment(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  if (ctx.student.profile === 'coached') {
    throw new ForbiddenError(
      'Sua avaliação é feita pelo seu professor — eu não avalio por cima disso.',
    );
  }
  if (!(await canUseAi(ctx.student))) {
    throw new ForbiddenError(
      'A avaliação por foto faz parte do plano Assistente com IA. Manda /planos para ver como ativar.',
    );
  }
  if (!features.ai) {
    throw new DomainError('A avaliação por IA está temporariamente indisponível.');
  }

  await setState(msg.channel, msg.externalId, 'photo.assess.frente', { photos: [] });
  return [
    {
      text: [
        '📸 *Avaliação corporal por foto*',
        '',
        'Manda 3 fotos de corpo inteiro, com roupa justa e boa luz:',
        '1. De frente',
        '2. De lado',
        '3. De costas',
        '',
        'Começa com a foto *de frente*:',
      ].join('\n'),
      parseMode: 'markdown',
      buttons: [{ label: 'Cancelar', data: '/cancelar' }],
    },
  ];
}

async function continuePhotoAssessment(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepKey: string,
  draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  const photos = (draft.photos ?? []) as AssessmentPhoto[];

  // A 4ª foto é opcional: botão encerra com as 3 obrigatórias.
  if (
    stepKey === 'extra' &&
    (input === 'photo.assess:done' || ['pronto', 'done', 'pular', 'skip'].includes(input.trim().toLowerCase()))
  ) {
    return runPhotoAssessment(ctx, msg, photos);
  }

  if (msg.media?.kind !== 'image') {
    return [
      {
        text: 'Manda como foto (câmera ou arquivo de imagem), corpo inteiro e boa luz.',
        parseMode: 'plain',
        buttons: stepKey === 'extra' ? [{ label: 'Pronto', data: 'photo.assess:done' }] : undefined,
      },
    ];
  }

  const path = await storeProgressPhoto(ctx.student.id, msg.channel, msg.media.providerId);
  const nextPhotos = [...photos, { label: stepKey, storagePath: path }];

  const next = stepKey === 'frente' ? 'lado' : stepKey === 'lado' ? 'costas' : stepKey === 'costas' ? 'extra' : null;
  if (next) {
    await setState(msg.channel, msg.externalId, `photo.assess.${next}`, { photos: nextPhotos });
    if (next === 'extra') {
      return [
        {
          text: '📸 Recebi. Se quiser, manda mais uma foto (ângulo livre) — ou toca em *Pronto* para eu avaliar.',
          parseMode: 'markdown',
          buttons: [{ label: 'Pronto', data: 'photo.assess:done' }],
        },
      ];
    }
    return [
      {
        text: `📸 Recebi a foto ${PHOTO_ASSESS_LABELS[stepKey] ?? ''}. Agora manda ${PHOTO_ASSESS_LABELS[next] ?? ''}:`,
        parseMode: 'plain',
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
  await clearState(msg.channel, msg.externalId);
  if (photos.length < 2) {
    return [
      {
        text: 'Preciso de pelo menos 2 fotos (frente + lado). Manda /avaliacao para recomeçar.',
        parseMode: 'plain',
      },
    ];
  }

  let result;
  try {
    result = await generateBodyAssessment({
      student: ctx.student,
      anamnesis: await getLatestAnamnesis(ctx.student.id),
      photos,
      operationId: `${msg.channel}:${msg.externalId}:${msg.providerMessageId ?? 'assessment'}`,
    });
  } catch (err) {
    if (err instanceof BillingProviderDeniedError) {
      return [
        {
          text: 'Sua cota de avaliações por foto deste ciclo acabou (1 rodada/semana no plano Full). Ela renova no próximo ciclo — ou manda /planos para ver as opções.',
          parseMode: 'plain',
        },
      ];
    }
    if (err instanceof AiUnavailableError) {
      return [{ text: err.message, parseMode: 'plain' }];
    }
    throw err;
  }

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
    lines.push('', '⚠️ Esta avaliação ficou marcada para revisão do profissional:');
    lines.push(...result.warnings.map((w) => `• ${w}`));
  }

  lines.push('', AI_DISCLAIMER_SHORT);

  return [{ text: lines.join('\n'), parseMode: 'markdown' }, mainMenu(ctx)];
}

// -----------------------------------------------------------------------------
// Refeição por foto
// -----------------------------------------------------------------------------

async function startMealPhoto(ctx: StudentContext, msg: InboundMessage): Promise<OutboundMessage[]> {
  if (ctx.student.profile === 'coached') {
    throw new ForbiddenError(
      'Sua alimentação é acompanhada pelo seu professor — registre com a orientação dele.',
    );
  }
  if (!(await canUseAi(ctx.student))) {
    throw new ForbiddenError(
      'A análise de refeição por foto faz parte do plano Assistente com IA. Manda /planos para ver como ativar.',
    );
  }
  if (!features.ai) {
    throw new DomainError('A análise por IA está temporariamente indisponível.');
  }

  await setState(msg.channel, msg.externalId, 'meal.photo', {});
  return [
    {
      text: '🍽️ *Refeição por foto*\n\nManda a foto do seu prato que eu estimo kcal e macros (em faixas). Até 3 fotos por dia no plano Full.',
      parseMode: 'markdown',
      buttons: [{ label: 'Cancelar', data: '/cancelar' }],
    },
  ];
}

async function continueMealPhoto(ctx: StudentContext, msg: InboundMessage): Promise<OutboundMessage[]> {
  const media = msg.media!;
  await clearState(msg.channel, msg.externalId);

  const path = await storeProgressPhoto(ctx.student.id, msg.channel, media.providerId);
  let result;
  try {
    result = await analyzeMealPhoto({
      student: ctx.student,
      anamnesis: await getLatestAnamnesis(ctx.student.id),
      storagePath: path,
      operationId: `${msg.channel}:${msg.externalId}:${msg.providerMessageId ?? 'meal'}`,
    });
  } catch (err) {
    if (err instanceof BillingProviderDeniedError) {
      return [
        {
          text: 'Você já usou suas 3 análises de refeição de hoje. O limite renova amanhã.',
          parseMode: 'plain',
        },
      ];
    }
    if (err instanceof AiUnavailableError) {
      return [{ text: err.message, parseMode: 'plain' }];
    }
    throw err;
  }

  const a = result.analysis;
  const lines = ['🍽️ *Estimativa da refeição*', ''];

  if (a.detectedItems.length) {
    lines.push(...a.detectedItems.map((item) => `• ${item.name} — ${item.estimatedPortion}`));
    lines.push('');
  }

  lines.push(`Calorias: ${a.estimatedCalories.lo}–${a.estimatedCalories.hi} kcal`);
  lines.push(
    `Proteína: ${a.estimatedProteinG.lo}–${a.estimatedProteinG.hi} g | ` +
    `Carbo: ${a.estimatedCarbsG.lo}–${a.estimatedCarbsG.hi} g | ` +
    `Gordura: ${a.estimatedFatG.lo}–${a.estimatedFatG.hi} g`,
  );

  if (a.summary) lines.push('', a.summary);

  if (a.needsClarification) {
    lines.push(
      '',
      '⚠️ Não consegui estimar bem esta refeição. Manda uma foto mais clara, ou descreve os alimentos em texto.',
    );
  }
  if (a.uncertaintyReasons.length) {
    lines.push('', 'Margem mais larga porque: ' + a.uncertaintyReasons.join('; ') + '.');
  }
  if (result.warnings.length) {
    lines.push('', '⚠️ ' + result.warnings.join('; ') + '.');
  }

  lines.push('', AI_DISCLAIMER_SHORT);

  return [{ text: lines.join('\n'), parseMode: 'markdown' }, mainMenu(ctx)];
}

// -----------------------------------------------------------------------------
// Segunda opinião de IA
// -----------------------------------------------------------------------------

async function startSecondOpinion(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  if (ctx.student.profile === 'coached') {
    throw new ForbiddenError(
      'Seu plano é do seu professor — para uma segunda opinião, fale com ele.',
    );
  }
  if (!(await canUseAi(ctx.student))) {
    throw new ForbiddenError(
      'A segunda opinião faz parte do plano Assistente com IA. Manda /planos para ver como ativar.',
    );
  }
  if (!features.ai) {
    throw new DomainError('A IA está temporariamente indisponível.');
  }

  await setState(msg.channel, msg.externalId, 'opinion.kind', {});
  return [
    {
      text: '🧠 *Segunda opinião*\n\nUma revisão crítica do seu plano atual com base na anamnese e nos seus últimos check-ins (até 2 por mês no plano Full).',
      parseMode: 'markdown',
      buttons: [
        { label: '🥗 Dieta', data: 'opinion:diet' },
        { label: '🏋️ Treino', data: 'opinion:workout' },
      ],
    },
  ];
}

function overallLabel(overall: 'on_track' | 'needs_tweaks' | 'concerning'): string {
  return {
    on_track: '🟢 Plano alinhado com o seu contexto atual.',
    needs_tweaks: '🟡 Plano ok, mas merece pequenos ajustes.',
    concerning: '🔴 Plano merece revisão de um profissional antes de você seguir.',
  }[overall];
}

async function continueSecondOpinion(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepKey: string,
  _draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  if (stepKey !== 'kind') {
    await clearState(msg.channel, msg.externalId);
    return [mainMenu(ctx)];
  }

  const kind = input === 'opinion:workout' ? 'workout' : input === 'opinion:diet' ? 'diet' : null;
  if (!kind) {
    return [
      {
        text: 'Escolhe uma das opções: dieta ou treino.',
        parseMode: 'plain',
        buttons: [
          { label: '🥗 Dieta', data: 'opinion:diet' },
          { label: '🏋️ Treino', data: 'opinion:workout' },
        ],
      },
    ];
  }
  await clearState(msg.channel, msg.externalId);

  const plan = await getActivePlan(ctx.student.id, kind);
  if (!plan) {
    return [
      {
        text:
          kind === 'diet'
            ? 'Você ainda não tem uma dieta ativa para revisar. Gera uma com /dieta primeiro.'
            : 'Você ainda não tem um treino ativo para revisar. Gera um com /treino primeiro.',
        parseMode: 'plain',
      },
    ];
  }

  let result;
  try {
    result = await generateSecondOpinion({
      student: ctx.student,
      anamnesis: await getLatestAnamnesis(ctx.student.id),
      plan,
      kind,
      recentCheckins: await listCheckins(ctx.student.id, 14),
      operationId: `${msg.channel}:${msg.externalId}:${msg.providerMessageId ?? 'opinion'}`,
    });
  } catch (err) {
    if (err instanceof BillingProviderDeniedError) {
      return [
        {
          text: 'Sua cota de segundas opiniões deste mês acabou (2 por mês no plano Full). Ela renova no próximo ciclo.',
          parseMode: 'plain',
        },
      ];
    }
    if (err instanceof AiUnavailableError) {
      return [{ text: err.message, parseMode: 'plain' }];
    }
    throw err;
  }

  const o = result.opinion;
  const lines = [
    `🧠 *Segunda opinião — ${kind === 'diet' ? 'dieta' : 'treino'}*`,
    '',
    overallLabel(o.overall),
  ];
  if (o.strengths.length) {
    lines.push('', '✅ *O que está sólido:*', ...o.strengths.map((s) => `• ${s}`));
  }
  if (o.concerns.length) {
    lines.push('', '⚠️ *Pontos de atenção:*', ...o.concerns.map((s) => `• ${s}`));
  }
  if (o.suggestedAdjustments.length) {
    lines.push('', '💡 *Ajustes para conversar com um profissional:*', ...o.suggestedAdjustments.map((s) => `• ${s}`));
  }
  lines.push('', o.summary);
  if (result.warnings.length) {
    lines.push('', '⚠️ ' + result.warnings.join(' '));
  }
  lines.push('', AI_DISCLAIMER_SHORT);

  return [{ text: lines.join('\n'), parseMode: 'markdown' }, mainMenu(ctx)];
}

// -----------------------------------------------------------------------------
// Coach IA: ajuste adaptativo do plano
// -----------------------------------------------------------------------------

async function startAdjustment(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  if (ctx.student.profile === 'coached') {
    throw new ForbiddenError(
      'Seu plano é do seu professor — ajustes passam por ele.',
    );
  }
  if (!(await canUseAi(ctx.student))) {
    throw new ForbiddenError(
      'O Coach IA faz parte do plano Assistente com IA. Manda /planos para ver como ativar.',
    );
  }
  if (!features.ai) {
    throw new DomainError('O Coach IA está temporariamente indisponível.');
  }

  await setState(msg.channel, msg.externalId, 'adapt.kind', {});
  return [
    {
      text: '🧠 *Coach IA — ajuste de plano*\n\nGero uma nova proposta ajustada pelos seus últimos registros (check-ins, peso e plano atual). Nada muda até você aprovar.',
      parseMode: 'markdown',
      buttons: [
        { label: '🥗 Ajustar dieta', data: 'adapt:diet' },
        { label: '🏋️ Ajustar treino', data: 'adapt:workout' },
      ],
    },
  ];
}

async function continueAdjustment(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepKey: string,
  _draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  if (stepKey !== 'kind') {
    await clearState(msg.channel, msg.externalId);
    return [mainMenu(ctx)];
  }

  const kind = input === 'adapt:workout' ? 'workout' : input === 'adapt:diet' ? 'diet' : null;
  if (!kind) {
    return [
      {
        text: 'Escolhe uma das opções: dieta ou treino.',
        parseMode: 'plain',
        buttons: [
          { label: '🥗 Ajustar dieta', data: 'adapt:diet' },
          { label: '🏋️ Ajustar treino', data: 'adapt:workout' },
        ],
      },
    ];
  }
  await clearState(msg.channel, msg.externalId);

  const operationId = `${msg.channel}:${msg.externalId}:${msg.providerMessageId ?? 'adjust'}`;
  const anamnesis = await getLatestAnamnesis(ctx.student.id);
  const currentPlan = await getActivePlan(ctx.student.id, kind);
  const adaptationContext = buildAdaptationContext({
    student: ctx.student,
    anamnesis,
    kind,
    currentPlan,
    checkins: await listCheckins(ctx.student.id, 14),
    measurements: await listMeasurements(ctx.student.id, 2),
  });

  let result;
  try {
    result =
      kind === 'diet'
        ? await generateDietPlan(ctx.student, anamnesis, { operationId, adaptationContext })
        : await generateWorkoutPlan(ctx.student, anamnesis, { operationId, adaptationContext });
  } catch (err) {
    if (err instanceof BillingProviderDeniedError) {
      return [
        {
          text: 'A cota de geração de planos do seu plano acabou neste ciclo. Ela renova no próximo — ou manda /planos para ver as opções.',
          parseMode: 'plain',
        },
      ];
    }
    if (err instanceof AiUnavailableError) {
      return [{ text: err.message, parseMode: 'plain' }];
    }
    throw err;
  }

  const body = kind === 'diet' ? formatDietPlan(result.plan) : formatWorkoutPlan(result.plan);
  const header = currentPlan
    ? 'Ajustei a proposta com base no seu plano atual e nos últimos registros:'
    : 'Você não tinha plano ativo — montei um do zero com o seu contexto:';

  const messages: OutboundMessage[] = [
    {
      text: `🧠 *Coach IA* — ${header}\n\n${body}`,
      parseMode: 'markdown',
    },
  ];

  if (result.warnings.length) {
    messages.push({
      text:
        '⚠️ Revisei a proposta e encontrei pontos fora do esperado:\n' +
        result.warnings.map((w) => `• ${w}`).join('\n') +
        '\n\nRecomendo validar com um profissional antes de seguir.',
      parseMode: 'plain',
    });
  }

  messages.push({
    text: `${AI_DISCLAIMER}\n\nQuer adotar esta proposta como seu plano atual?`,
    parseMode: 'markdown',
    buttons: [
      { label: 'Li e aceito', data: `plan:accept:${result.plan.id}` },
      { label: 'Descartar', data: 'menu:main' },
    ],
  });

  return messages;
}

const CHECKIN_SEQUENCE = ['diet', 'workout', 'energy', 'notes'] as const;

async function startCheckin(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  await setState(msg.channel, msg.externalId, 'checkin.diet', {});
  return [
    {
      text: 'Como foi sua aderência à dieta hoje?',
      parseMode: 'plain',
      buttons: [
        { label: '💯 100%', data: '100' },
        { label: '👍 ~75%', data: '75' },
        { label: '😐 ~50%', data: '50' },
        { label: '👎 ~25%', data: '25' },
      ],
    },
  ];
}

async function continueCheckin(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepKey: string,
  draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  const data = (draft.data ?? {}) as Record<string, unknown>;

  switch (stepKey) {
    case 'diet': {
      const pct = Number(input.replace(/\D/g, ''));
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        return [{ text: 'Escolhe uma das opções, ou manda um número de 0 a 100.', parseMode: 'plain' }];
      }
      data.dietAdherencePct = pct;
      await setState(msg.channel, msg.externalId, 'checkin.workout', { data });
      return [
        {
          text: 'Treinou hoje?',
          parseMode: 'plain',
          buttons: [
            { label: '✅ Treinei', data: 'sim' },
            { label: '❌ Não treinei', data: 'nao' },
            { label: '😴 Dia de descanso', data: 'descanso' },
          ],
        },
      ];
    }

    case 'workout': {
      const v = input.trim().toLowerCase();
      // Descanso planejado não conta como falha — marcamos null, não false.
      data.workoutCompleted = v === 'descanso' ? null : ['sim', 's', 'yes'].includes(v);
      await setState(msg.channel, msg.externalId, 'checkin.energy', { data });
      return [
        {
          text: 'Como está sua energia hoje, de 1 a 5?',
          parseMode: 'plain',
          buttons: [
            { label: '1 😴', data: '1' },
            { label: '2', data: '2' },
            { label: '3 🙂', data: '3' },
            { label: '4', data: '4' },
            { label: '5 🔥', data: '5' },
          ],
        },
      ];
    }

    case 'energy': {
      const n = Number(input.replace(/\D/g, ''));
      if (!Number.isInteger(n) || n < 1 || n > 5) {
        return [{ text: 'Um número de 1 a 5.', parseMode: 'plain' }];
      }
      data.energyLevel = n;
      await setState(msg.channel, msg.externalId, 'checkin.notes', { data });
      return [
        {
          text: 'Quer deixar alguma observação? (ou manda *pular*)',
          parseMode: 'markdown',
          buttons: [{ label: 'Pular', data: 'pular' }],
        },
      ];
    }

    case 'notes': {
      const v = input.trim();
      if (!['pular', 'skip', '-'].includes(v.toLowerCase())) {
        data.notes = v.slice(0, 1000);
      }

      const referenceDate = todayInTimezone(ctx.student.timezone);
      await upsertCheckin({
        studentId: ctx.student.id,
        referenceDate,
        dietAdherencePct: data.dietAdherencePct as number,
        workoutCompleted: data.workoutCompleted as boolean | null,
        energyLevel: data.energyLevel as number,
        notes: (data.notes as string) ?? null,
      });
      await clearState(msg.channel, msg.externalId);

      // Cada check-in agenda o lembrete do dia seguinte, formando uma corrente.
      // Falha aqui não pode derrubar o check-in que o aluno acabou de fazer.
      void scheduleNextCheckinReminder(ctx.student.id, ctx.student.timezone).catch((err) =>
        logger.warn({ err, studentId: ctx.student.id }, 'não consegui agendar o lembrete'),
      );

      const checkins = await listCheckins(ctx.student.id, 30);
      const stats = computeProgress(checkins, [], 30);

      return [
        {
          text: [
            '✅ *Check-in registrado!*',
            '',
            stats.currentStreakDays > 1
              ? `🔥 ${stats.currentStreakDays} dias seguidos. Continua assim.`
              : 'Primeiro passo dado. Amanhã tem mais.',
          ].join('\n'),
          parseMode: 'markdown',
        },
      ];
    }

    default:
      await clearState(msg.channel, msg.externalId);
      return [mainMenu(ctx)];
  }
}

// -----------------------------------------------------------------------------
// Planos
// -----------------------------------------------------------------------------

async function showPlan(
  ctx: StudentContext,
  kind: 'diet' | 'workout',
  operationId?: string,
): Promise<OutboundMessage[]> {
  const plan = await getActivePlan(ctx.student.id, kind);
  const label = kind === 'diet' ? 'dieta' : 'treino';

  if (plan) {
    const body = kind === 'diet' ? formatDietPlan(plan) : formatWorkoutPlan(plan);
    const footer = plan.created_by === 'ai' ? `\n\n${AI_DISCLAIMER_SHORT}` : '';
    return [{ text: body + footer, parseMode: 'markdown' }];
  }

  // Aluno com professor nunca recebe oferta de gerar plano — quem prescreve
  // é o profissional. Esta é a regra central do perfil 'coached'.
  if (ctx.student.profile === 'coached') {
    return [
      {
        text:
          `Você ainda não tem ${label} publicada por ${ctx.coach?.full_name ?? 'seu professor'}. ` +
          'Assim que ele publicar, aparece aqui.',
        parseMode: 'plain',
      },
    ];
  }

  if (ctx.student.profile === 'ai' && features.ai) {
    return [
      {
        text: `Você ainda não tem ${label} cadastrada. Quer que eu monte uma sugestão?`,
        parseMode: 'plain',
        buttons: [
          { label: `Sugerir ${label}`, data: kind === 'diet' ? 'ai:diet' : 'ai:workout' },
          { label: 'Agora não', data: 'menu:main' },
        ],
      },
    ];
  }

  return [
    {
      text:
        `Você ainda não tem ${label} cadastrada. No plano básico, seu ${label} é ` +
        'cadastrado pelo painel. Fale com seu profissional ou ative o assistente com IA.',
      parseMode: 'plain',
    },
  ];
}

async function generateAiPlan(
  ctx: StudentContext,
  kind: 'diet' | 'workout',
  operationId?: string,
): Promise<OutboundMessage[]> {
  if (ctx.student.profile === 'coached') {
    throw new ForbiddenError(
      'Sua dieta e seu treino são prescritos pelo seu professor — eu não gero nada por cima disso.',
    );
  }
  // Confere perfil *e* assinatura. Só o perfil deixaria uma janela entre o
  // cancelamento no Stripe e a chegada do webhook em que a IA seguiria ativa.
  if (!(await canUseAi(ctx.student))) {
    throw new ForbiddenError(
      'A geração com IA faz parte do plano Assistente com IA. Manda /planos para ver como ativar.',
    );
  }
  if (!features.ai) {
    throw new DomainError('A geração com IA está temporariamente indisponível.');
  }

  const anamnesis = await getLatestAnamnesis(ctx.student.id);
  const verdict = evaluateAiEligibility(ctx.student, anamnesis);
  if (!verdict.allowed) {
    return [{ text: verdict.message!, parseMode: 'plain' }];
  }

  const result =
    kind === 'diet'
      ? await generateDietPlan(ctx.student, anamnesis, { operationId })
      : await generateWorkoutPlan(ctx.student, anamnesis, { operationId });

  const body =
    kind === 'diet' ? formatDietPlan(result.plan) : formatWorkoutPlan(result.plan);

  const messages: OutboundMessage[] = [{ text: body, parseMode: 'markdown' }];

  if (result.warnings.length) {
    messages.push({
      text:
        '⚠️ Revisei a sugestão e encontrei pontos fora do esperado:\n' +
        result.warnings.map((w) => `• ${w}`).join('\n') +
        '\n\nRecomendo fortemente validar com um profissional antes de seguir.',
      parseMode: 'plain',
    });
  }

  messages.push({
    text: `${AI_DISCLAIMER}\n\nQuer adotar esta sugestão como seu plano atual?`,
    parseMode: 'markdown',
    buttons: [
      { label: 'Li e aceito', data: `plan:accept:${result.plan.id}` },
      { label: 'Descartar', data: 'menu:main' },
    ],
  });

  return messages;
}

/**
 * Aceite explícito do aluno avulso.
 *
 * É este aceite que move o plano de 'pending_review' para 'active' e marca a
 * geração como 'auto_released' — o registro de que o disclaimer foi mostrado
 * e aceito antes de virar prescrição vigente.
 */
async function acceptAiPlan(ctx: StudentContext, planId: string): Promise<OutboundMessage[]> {
  if (ctx.student.profile === 'coached') {
    throw new ForbiddenError('Planos do seu professor só ele pode ativar.');
  }

  const plan = unwrap<{ id: string; student_id: string; ai_generation_id: string | null }>(
    await db.from('plans').select('id, student_id, ai_generation_id').eq('id', planId).single(),
  );
  if (plan.student_id !== ctx.student.id) {
    throw new ForbiddenError('Esse plano não é seu.');
  }

  await activatePlan(planId, null);
  if (plan.ai_generation_id) {
    await db
      .from('ai_generations')
      .update({ review_status: 'auto_released', reviewed_at: new Date().toISOString() })
      .eq('id', plan.ai_generation_id);
  }

  return [
    {
      text: '✅ Pronto, esse é seu plano atual. Consulta quando quiser com /dieta ou /treino.',
      parseMode: 'plain',
    },
    mainMenu(ctx),
  ];
}

// -----------------------------------------------------------------------------
// Progresso
// -----------------------------------------------------------------------------

async function showProgress(ctx: StudentContext): Promise<OutboundMessage[]> {
  const periodDays = 30;
  const [checkins, measurements, skinfolds] = await Promise.all([
    listCheckins(ctx.student.id, periodDays),
    listMeasurements(ctx.student.id, 100),
    listSkinfoldAssessments(ctx.student.id, 20),
  ]);

  const stats = computeProgress(checkins, measurements, periodDays);
  if (stats.checkinCount === 0 && measurements.length === 0 && skinfolds.length === 0) {
    return [
      {
        text: 'Ainda não tenho dados seus. Manda /checkin ou /peso para começarmos a série.',
        parseMode: 'plain',
      },
    ];
  }

  const messages: OutboundMessage[] = [
    {
      text: formatProgress(stats, periodDays, {
        latestMeasurement: measurements[0] ?? null,
        previousMeasurement: measurements[1] ?? null,
        latestSkinfold: skinfolds[0] ?? null,
      }),
      parseMode: 'markdown',
    },
  ];

  if (features.ai && ctx.student.profile !== 'coached' && stats.checkinCount >= 3) {
    messages.push({
      text: 'Quer que eu escreva uma leitura do seu progresso?',
      parseMode: 'plain',
      buttons: [{ label: '✨ Gerar leitura', data: 'menu:summary' }],
    });
  }

  return messages;
}
async function showReport(ctx: StudentContext): Promise<OutboundMessage[]> {
  const periodDays = 30;

  const [checkins, measurements, skinfolds] = await Promise.all([
    listCheckins(ctx.student.id, periodDays),
    listMeasurements(ctx.student.id, 30),
    listSkinfoldAssessments(ctx.student.id, 3),
  ]);

  const stats = computeProgress(checkins, measurements, periodDays);
  if (stats.checkinCount === 0 && measurements.length === 0 && skinfolds.length === 0) {
    return [{ text: 'Ainda não tenho dados seus para gerar um relatório. Manda /checkin ou /peso.', parseMode: 'plain' }];
  }

  const weightSeries = buildWeightSeries(checkins, measurements);
  const bodyFat = await latestBodyFat(ctx.student.id, skinfolds);
  const measurementsPaired = measurementPairs(measurements[0] ?? null);
  const notes = checkins.map((c) => c.notes).filter((n): n is string => Boolean(n));

  const data: PdfReportData = {
    studentName: ctx.student.full_name,
    generatedAt: new Date(),
    rangeLabel: `últimos ${periodDays} dias`,
    weightSeries,
    bodyFatPct: bodyFat.pct,
    bodyFatSource: bodyFat.source,
    checkinStreak: stats.currentStreakDays,
    checkinCount: stats.checkinCount,
    adherenceRate: stats.avgDietAdherencePct,
    measurements: measurementsPaired,
    notes,
  };

  try {
    const content = buildProgressReportPdf(data);
    return [
      {
        text: '📄 Relatório de progresso gerado.',
        parseMode: 'plain',
        document: {
          filename: `progresso-${ctx.student.id.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.pdf`,
          content,
          mimeType: 'application/pdf',
        },
      },
    ];
  } catch (err) {
    logger.error({ studentId: ctx.student.id, err }, 'falha ao gerar PDF do relatório');
    return [{ text: 'Não consegui montar o PDF agora. Tenta de novo mais tarde.', parseMode: 'plain' }];
  }
}

async function showHabits(ctx: StudentContext): Promise<OutboundMessage[]> {
  const checkins = await listCheckins(ctx.student.id, 30);
  if (checkins.length === 0) {
    return [{ text: 'Ainda não registrei hábitos seus. Manda /checkin para começarmos.', parseMode: 'plain' }];
  }

  const streaks = computeHabitStreaks(checkins, new Date());
  const waterIcon = streaks.waterStreakDays > 0 ? '💧' : '🫙';
  const workoutIcon = streaks.workoutStreakDays > 0 ? '🏋️' : '💤';
  const checkinIcon = streaks.checkinStreakDays > 0 ? '📅' : '📭';

  const lines = [
    '*Seus hábitos (30 dias)*',
    `${checkinIcon} Check-ins seguidos: *${streaks.checkinStreakDays}* dia(s)`,
    `${workoutIcon} Treinos seguidos: *${streaks.workoutStreakDays}* dia(s)`,
    `${waterIcon} Água (≥2 L) seguidos: *${streaks.waterStreakDays}* dia(s)`,
    '',
    `Nos últimos 30 dias: ${streaks.workoutsInPeriod} treinos e ${streaks.waterDaysInPeriod} dias com água em dia.`,
    '',
    'Marque sua água e seu treino no /checkin para não quebrar a sequência.',
  ];

  return [{ text: lines.join('\n'), parseMode: 'markdown' }];
}

function buildWeightSeries(
  checkins: { reference_date: string; weight_kg: number | null }[],
  measurements: { measured_at: string; weight_kg: number | null }[],
): { label: string; weightKg: number }[] {
  const merged: Record<string, number> = {};
  for (const c of checkins) {
    if (c.weight_kg !== null) merged[c.reference_date] = Number(c.weight_kg);
  }
  for (const m of measurements) {
    if (m.weight_kg !== null) merged[m.measured_at.slice(0, 10)] = Number(m.weight_kg);
  }
  return Object.entries(merged)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, weightKg]) => ({ label: formatShortDate(date), weightKg }));
}

async function latestBodyFat(
  studentId: string,
  skinfolds: { estimated_body_fat_pct: number | null; measured_at: string }[],
): Promise<{ pct: number | null; source: string | null }> {
  const photo = unwrapMaybe<{ estimated_body_fat_pct: number | null; created_at: string }>(
    await db
      .from('body_assessments')
      .select('estimated_body_fat_pct, created_at')
      .eq('student_id', studentId)
      .not('estimated_body_fat_pct', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  const skinfold = skinfolds.find((s) => s.estimated_body_fat_pct !== null);

  const candidates: { at: string; pct: number; source: string }[] = [];
  if (photo?.estimated_body_fat_pct !== null && photo?.estimated_body_fat_pct !== undefined) {
    candidates.push({ at: photo.created_at, pct: Number(photo.estimated_body_fat_pct), source: 'avaliação por foto' });
  }
  if (skinfold?.estimated_body_fat_pct !== null && skinfold?.estimated_body_fat_pct !== undefined) {
    candidates.push({ at: skinfold.measured_at, pct: Number(skinfold.estimated_body_fat_pct), source: 'avaliação de dobras' });
  }
  if (candidates.length === 0) return { pct: null, source: null };
  candidates.sort((a, b) => (a.at > b.at ? -1 : 1));
  return { pct: candidates[0]!.pct, source: candidates[0]!.source };
}

function measurementPairs(row: Measurement | null): { label: string; value: string }[] {
  if (!row) return [];
  const labelFor: Record<string, string> = {
    weight_kg: 'Peso',
    waist_cm: 'Cintura',
    hip_cm: 'Quadril',
    chest_cm: 'Tórax',
    arm_left_relaxed_cm: 'Braço E. relaxado',
    arm_right_relaxed_cm: 'Braço D. relaxado',
    thigh_left_cm: 'Coxa E.',
    thigh_right_cm: 'Coxa D.',
    calf_left_cm: 'Panturrilha E.',
    calf_right_cm: 'Panturrilha D.',
    neck_cm: 'Pescoço',
  };
  const out: { label: string; value: string }[] = [];
  for (const [col, label] of Object.entries(labelFor)) {
    const raw = (row as unknown as Record<string, unknown>)[col];
    if (typeof raw === 'number' && raw !== null) out.push({ label, value: `${raw} cm` });
  }
  return out;
}

async function aiSummary(ctx: StudentContext, operationId?: string): Promise<OutboundMessage[]> {
  if (!features.ai) throw new DomainError('O resumo por IA está indisponível no momento.');

  const periodDays = 30;
  const [checkins, measurements] = await Promise.all([
    listCheckins(ctx.student.id, periodDays),
    listMeasurements(ctx.student.id, 100),
  ]);
  const stats = computeProgress(checkins, measurements, periodDays);

  const summary = await generateProgressSummary(
    {
      studentName: ctx.student.full_name ?? 'Aluno',
      periodDays,
      ...stats,
      recentNotes: checkins.map((c) => c.notes).filter((n): n is string => Boolean(n)),
    },
    { studentId: ctx.student.id, operationId },
  );

  return [{ text: `${summary}\n\n${AI_DISCLAIMER_SHORT}`, parseMode: 'plain' }];
}

function formatShortDate(isoDate: string): string {
  const [, month, day] = isoDate.split('-');
  return `${day}/${month}`;
}
