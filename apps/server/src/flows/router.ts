import { DomainError, ForbiddenError, toUserMessage } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import type { InboundMessage, OutboundMessage } from '../messaging/types.js';
import { clearState, getState, logMessage, setState } from '../repos/conversation.js';
import {
  acceptTerms, createSelfServeStudent, findStudentByChannel, touchChannel,
  touchStudentSeen, type StudentContext,
} from '../repos/students.js';
import { BillingProviderDeniedError, withWhisperReservation } from '../billing/ai-gate.js';
import { WhisperNotConfiguredError } from '../whisper/adapter.js';
import { downloadMedia } from '../repos/media.js';
import { welcome, mainMenu, categoryMenu, parseMenuCategory, helpText, hasCompletedAnamnesis } from './menu.js';
import { startCommand, startAnamnesis, continueAnamnesis, startAnamnesisEdit, startAnamnesisEditSection, continueAnamnesisEdit } from './onboarding.js';
import {
  showProfile, manageSubscription, showProducts, startCheckout, confirmDeletion, deleteMyData,
  startIdentityEdit, continueIdentityEdit,
} from './account.js';
import {
  MEASURE_SEQUENCE, measurementChoice, startAnthropometric, measurePrompt, continueMeasure,
  startSkinfolds, continueSkinfold, startCheckin, continueCheckin, restartCheckin, handleProgressPhoto,
  showWater, addWater, startWaterCustom, continueWaterCustom,
} from './tracking.js';
import {
  startPhotoAssessment, continuePhotoAssessment, startBodyGuideSetup, continueBodyGuideSetup,
} from './photo-assessment.js';
import { startMealLog, continueMealFlow } from './meal-tracking.js';
import {
  startCoach, continueCoach,
  startSecondOpinion, continueSecondOpinion, startAdjustment, continueAdjustment,
  showPlan, generateAiPlan, acceptAiPlan,
} from './strategy.js';
import { showProgress, showReport, showHabits, aiSummary } from './progress.js';
import { showWeeklySummary } from './weekly-summary.js';
import { handleMacroQuestion, isLikelyMacroQuestion } from './macro-advisor.js';
import {
  confirmStrategyImportById, continueStrategyImport, rejectStrategyImportById, startStrategyImport,
} from './strategy-import.js';
import { continueWorkoutSession, startWorkoutLogging } from './workout-session.js';

/**
 * Roteador do bot. Recebe uma mensagem já normalizada e devolve as respostas.
 *
 * É deliberadamente puro em relação ao canal: não sabe se veio do Telegram ou
 * do WhatsApp. Toda a lógica de produto vive nos módulos de `flows/`, e é por
 * isso que suportar a segunda plataforma custa um adapter, não uma segunda
 * implementação. Este arquivo só faz o despacho — cada domínio (onboarding,
 * tracking, avaliação por foto, refeição, estratégia, progresso, conta) mora
 * no próprio módulo.
 */

export async function handleMessage(msg: InboundMessage): Promise<OutboundMessage[]> {
  const input = (msg.callbackData ?? msg.text ?? '').trim();

  let ctx = await findStudentByChannel(msg.channel, msg.externalId);

  if (!ctx) {
    // A media upload is never a valid reason to create a new student. This
    // prevents a transient channel lookup failure from silently restarting a
    // completed /comecar wizard and asking for the whole registration again.
    if (msg.media) {
      logger.error({ channel: msg.channel, externalId: msg.externalId }, 'mídia recebida sem cadastro de aluno');
      return [{
        text: 'Não consegui localizar seu cadastro agora. Não vou reiniciar seu cadastro: aguarde um instante e tente enviar a foto novamente. Se for seu primeiro acesso, mande /comecar.',
        parseMode: 'plain',
      }];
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
    if (photoState && photoState.step.startsWith('guide.')) {
      return continueBodyGuideSetup(
        ctx, msg, photoState.step.slice('guide.'.length), photoState.draft,
      );
    }
    if (photoState && photoState.step.startsWith('photo.assess')) {
      return continuePhotoAssessment(
        ctx, msg, input, photoState.step.slice('photo.assess.'.length), photoState.draft,
      );
    }
    if (photoState && photoState.step.startsWith('meal.')) {
      return continueMealFlow(ctx, msg, input);
    }
    if (photoState && photoState.step.startsWith('strategy_import.')) {
      return continueStrategyImport(ctx, msg, input, photoState.step.slice('strategy_import.'.length));
    }
    // Foto sem legenda é foto de progresso. Precisa vir antes do roteamento por
    // texto: com `input` vazio, cairia no "não entendi" — que é como o bot se
    // comportava e era péssimo para quem acabou de mandar uma foto do espelho.
    if (!input) return handleProgressPhoto(ctx, msg);
  }

  // Documento (hoje só PDF): só faz sentido dentro do wizard de importação
  // de estratégia — fora dele não há o que fazer com um arquivo.
  if (msg.media?.kind === 'document') {
    const docState = await getState(msg.channel, msg.externalId);
    if (docState && docState.step.startsWith('strategy_import.')) {
      return continueStrategyImport(ctx, msg, input, docState.step.slice('strategy_import.'.length));
    }
    return [{ text: 'Manda /importar antes de enviar um arquivo, para eu saber o que fazer com ele.', parseMode: 'plain' }];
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
      return startCommand(ctx, msg);

    case lower === 'aceito' || input === 'accept:terms': {
      await acceptTerms(ctx.student.id);
      if (await hasCompletedAnamnesis(ctx.student.id)) return [mainMenu(ctx)];
      // acceptTerms grava no banco mas não muda o `ctx` já carregado nesta
      // mensagem — sem recarregar, startAnamnesis vê terms_accepted_at ainda
      // nulo (valor de antes da gravação) e devolve welcome() de novo em vez
      // de abrir a anamnese. Só o segundo toque em "Aceito" (que carrega um
      // `ctx` novo, já com a gravação) funcionava antes deste fix.
      const refreshed = await findStudentByChannel(msg.channel, msg.externalId);
      return [
        { text: '✅ Registrado, obrigado.', parseMode: 'plain' },
        ...(await startAnamnesis(refreshed ?? ctx, msg)),
      ];
    }

    case lower === '/menu' || input === 'menu:main':
      return [mainMenu(ctx)];

    case input.startsWith('menu:cat:'): {
      const cat = parseMenuCategory(input.slice('menu:cat:'.length));
      if (!cat) return [mainMenu(ctx)];
      return [categoryMenu(cat)];
    }

    case lower === '/anamnese' || input === 'menu:anamnesis':
      // Etapa 9: quem já completou a anamnese não re-pergunta identidade —
      // abre o modo edição por seções. Quem nunca completou segue o wizard.
      if (await hasCompletedAnamnesis(ctx.student.id)) return startAnamnesisEdit(ctx, msg);
      return startAnamnesis(ctx, msg);

    case input.startsWith('anamnesis-edit.'):
      return startAnamnesisEditSection(ctx, msg, input.slice('anamnesis-edit.'.length));

    case lower === '/peso' || input === 'menu:weight':
      await setState(msg.channel, msg.externalId, 'measure.weight', {});
      return [measurePrompt(MEASURE_SEQUENCE[0]!)];

    case lower === '/agua' || lower === '/água' || input === 'menu:water':
      return showWater(ctx);

    case input.startsWith('water:add:'): {
      const amount = input.slice('water:add:'.length);
      if (amount === 'custom') return startWaterCustom(ctx, msg);
      return addWater(ctx, msg, Number(amount));
    }

    case lower === '/medidas' || input === 'menu:measures':
      return [measurementChoice()];

    case input === 'measure:anthropometric':
      return startAnthropometric(ctx, msg);

    case input === 'measure:skinfolds':
      return startSkinfolds(ctx, msg);

    // Só chega aqui se o estado do convite pós-peso já tiver expirado (ex.:
    // toque num botão de mensagem antiga) — com o convite ativo, quem trata
    // é continueSkinfold via o estado skinfold.offer.
    case input === 'measure:skinfolds:decline':
      return [{ text: 'Sem problema, fica pra próxima.', parseMode: 'plain' }, mainMenu(ctx)];

    case input.startsWith('measure:skinfolds:'):
      return startSkinfolds(ctx, msg, input.slice('measure:skinfolds:'.length));

    case lower === '/checkin' || input === 'menu:checkin':
      return startCheckin(ctx, msg);

    case input === 'checkin:redo':
      return restartCheckin(ctx, msg);

    case lower === '/avaliacao' || input === 'menu:assessment':
      return startPhotoAssessment(ctx, msg);

    case lower === '/guia' || lower === '/fotos_guia' || lower === '/modelos':
      return startBodyGuideSetup(ctx, msg);

    case lower === '/refeicao' || input === 'menu:meal':
      return startMealLog(ctx, msg);

    case input.startsWith('meal:'):
      return continueMealFlow(ctx, msg, input);

    case lower === '/coach' || input === 'menu:coach':
      return startCoach(ctx, msg);

    case lower === '/segundaopiniao' || input === 'menu:opinion':
      return startSecondOpinion(ctx, msg);

    case lower === '/ajustar' || input === 'menu:adjust':
      return startAdjustment(ctx, msg);

    case lower === '/importar' || input === 'menu:import':
      return startStrategyImport(ctx, msg);

    case input.startsWith('stratimport:confirm:'):
      return confirmStrategyImportById(ctx, input.slice('stratimport:confirm:'.length));

    case input.startsWith('stratimport:reject:'):
      return rejectStrategyImportById(ctx, input.slice('stratimport:reject:'.length));

    case lower === '/dieta' || input === 'menu:diet':
      return showPlan(ctx, 'diet');

    case lower === '/treino' || input === 'menu:workout':
      return showPlan(ctx, 'workout');

    case lower === '/treinando' || input === 'menu:workout_session':
      return startWorkoutLogging(ctx, msg);

    case lower === '/progresso' || input === 'menu:progress':
      return showProgress(ctx);

    case lower === '/habitos' || input === 'menu:habits':
      return showHabits(ctx);

    case lower === '/relatorio' || input === 'menu:report':
      return showReport(ctx);

    case lower === '/resumosemanal' || input === 'menu:weeklysummary':
      return showWeeklySummary(ctx);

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

    case input === 'account:edit_identity':
      return startIdentityEdit(ctx, msg);

    case lower === '/planos' || input === 'menu:products':
      return showProducts(ctx);

    case lower === '/assinatura' || input === 'menu:subscription':
      return manageSubscription(ctx);

    case input.startsWith('buy:'):
      return startCheckout(ctx, input.slice('buy:'.length));

    case lower === '/apagar' || input === 'menu:delete':
      return confirmDeletion();

    case input === 'delete:confirm':
      return deleteMyData(ctx, msg);

    case lower === '/ajuda' || lower === '/help' || input === 'menu:help':
      return [helpText(ctx)];

    default: {
      // Único ponto do bot que interpreta texto livre em vez de botão/comando
      // (cadia-execution-plan.md, Fase 4: consultor de macros conversacional,
      // plano Plus). Fora isso, cai no "não entendi" de sempre.
      if (await isLikelyMacroQuestion(ctx, input)) {
        return handleMacroQuestion(ctx, msg, input, operationId);
      }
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
}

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
  if (step.startsWith('anamnesis-edit.')) {
    return continueAnamnesisEdit(ctx, msg, input, step.slice('anamnesis-edit.'.length), draft);
  }
  if (step.startsWith('account:edit_identity.')) {
    return continueIdentityEdit(ctx, msg, input, step.slice('account:edit_identity.'.length), draft);
  }
  if (step.startsWith('measure.')) {
    return continueMeasure(ctx, msg, input, step.slice('measure.'.length), draft);
  }
  if (step === 'water.custom') {
    return continueWaterCustom(ctx, msg, input);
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
    return continueMealFlow(ctx, msg, input);
  }
  if (step.startsWith('coach.')) {
    return continueCoach(ctx, msg, input, step.slice('coach.'.length), draft);
  }
  if (step.startsWith('opinion.')) {
    return continueSecondOpinion(ctx, msg, input, step.slice('opinion.'.length), draft);
  }
  if (step.startsWith('adapt.')) {
    return continueAdjustment(ctx, msg, input, step.slice('adapt.'.length), draft);
  }
  if (step.startsWith('strategy_import.')) {
    return continueStrategyImport(ctx, msg, input, step.slice('strategy_import.'.length));
  }
  if (step.startsWith('workout.')) {
    return continueWorkoutSession(ctx, msg, input, step.slice('workout.'.length), draft);
  }

  await clearState(msg.channel, msg.externalId);
  return [mainMenu(ctx)];
}
