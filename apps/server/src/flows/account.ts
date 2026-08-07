import { db } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import type { InboundMessage, OutboundMessage } from '../messaging/types.js';
import { clearState, setState } from '../repos/conversation.js';
import { getLatestAnamnesis, updateStudent, type StudentContext } from '../repos/students.js';
import { latestMeasurement, firstMeasurement } from '../repos/tracking.js';
import { deleteAllPhotos } from '../repos/media.js';
import { stepById, type AnswerValue } from './anamnesis.js';
import {
  buildCheckoutLink, buildPortalLink, formatPrice, listStudentProducts,
} from '../billing/plans.js';

/**
 * Mostra os dados cadastrais e o que falta.
 *
 * A geração por IA aponta para cá quando falta peso, altura, nascimento ou
 * sexo — todos coletados na anamnese. Por isso o caminho de correção é refazer
 * a anamnese, e não um segundo formulário que gravaria os mesmos campos.
 */
export async function showProfile(ctx: StudentContext): Promise<OutboundMessage[]> {
  const [anamnesis, latest, first] = await Promise.all([
    getLatestAnamnesis(ctx.student.id),
    latestMeasurement(ctx.student.id),
    firstMeasurement(ctx.student.id),
  ]);
  const s = ctx.student;

  // `measurements` é a série canônica de peso. Peso atual = última medição
  // (mais recente por measured_at); peso inicial = primeira. `anamnesis` só
  // entra como fonte quando o aluno não tem medição alguma.
  const hasMeasurements = latest !== null;
  const currentWeightKg = latest?.weight_kg
    ?? (hasMeasurements ? null : anamnesis?.weight_kg ?? null);
  const initialWeightKg = first?.weight_kg
    ?? (hasMeasurements ? null : anamnesis?.weight_kg ?? null);

  const missing: string[] = [];
  if (!s.full_name) missing.push('nome');
  if (!s.birth_date) missing.push('data de nascimento');
  if (!s.sex) missing.push('sexo biológico');
  if (!s.height_cm) missing.push('altura');
  if (currentWeightKg === null && !anamnesis?.weight_kg) missing.push('peso');

  const sexLabel = s.sex
    ? { female: 'feminino', male: 'masculino', other: 'não informado' }[s.sex]
    : '—';

  const weightLabel = currentWeightKg !== null
    ? `Peso: ${currentWeightKg} kg${initialWeightKg !== null ? ` (inicial: ${initialWeightKg} kg)` : ''}`
    : 'Peso: —';

  const lines = [
    '*Seus dados*',
    '',
    `Nome: ${s.full_name ?? '—'}`,
    `Nascimento: ${s.birth_date ? s.birth_date.split('-').reverse().join('/') : '—'}`,
    `Sexo: ${sexLabel}`,
    `Altura: ${s.height_cm ? `${s.height_cm} cm` : '—'}`,
    weightLabel,
    '',
    `Perfil: ${
      { basic: 'Assistente Básico', ai: 'Assistente com IA' }[s.profile]
    }`,
  ];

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
        { label: '✏️ Editar identidade', data: 'account:edit_identity' },
        { label: '⚖️ Atualizar peso', data: 'menu:weight' },
      ],
    },
  ];
}

/**
 * Edição de identidade (`full_name`, `birth_date`, `sex`, `height_cm`) — um
 * caminho deliberadamente raro, fora do menu de seções da anamnese (Etapa 9).
 * Reusa os passos de identidade do wizard, mas termina numa confirmação
 * explícita antes de gravar em `students`.
 */

const IDENTITY_SEQUENCE: string[] = ['full_name', 'birth_date', 'sex', 'height_cm'];

function askIdentityStep(stepId: string): OutboundMessage {
  const step = stepById(stepId)!;
  return {
    text: `${step.prompt}\n_Mudar isso é raro — só aqui no /perfil._`,
    parseMode: 'markdown',
    buttons: step.buttons,
  };
}

function identityConfirm(answers: Record<string, AnswerValue>): OutboundMessage {
  const sexLabel = { female: 'feminino', male: 'masculino', other: 'não informado' }[String(answers.sex)] ?? '—';
  const birth = answers.birth_date ? String(answers.birth_date).split('-').reverse().join('/') : '—';
  return {
    text: [
      'Confere seus dados atualizados:',
      '',
      `Nome: ${answers.full_name ?? '—'}`,
      `Nascimento: ${birth}`,
      `Sexo: ${sexLabel}`,
      `Altura: ${answers.height_cm ?? '—'} cm`,
      '',
      'Mudar isso é raro — confirma?',
    ].join('\n'),
    parseMode: 'markdown',
    buttons: [
      { label: 'Sim, confirma', data: 'ans:sim' },
      { label: 'Não, deixa como está', data: 'ans:nao' },
    ],
  };
}

export async function startIdentityEdit(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  const first = 'full_name';
  await setState(msg.channel, msg.externalId, `account:edit_identity.${first}`, { answers: {} });
  return [askIdentityStep(first)];
}

export async function continueIdentityEdit(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepId: string,
  draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  const answers = { ...((draft.answers ?? {}) as Record<string, AnswerValue>) };

  if (stepId === 'confirm') {
    const v = input.trim().toLowerCase().replace(/^ans:/, '');
    if (['sim', 's', 'yes', 'confirmar', 'quero'].includes(v)) {
      await updateStudent(ctx.student.id, {
        full_name: String(answers.full_name ?? ''),
        birth_date: (answers.birth_date as string | null) ?? null,
        sex: (answers.sex as StudentContext['student']['sex']) ?? null,
        height_cm: typeof answers.height_cm === 'number' ? answers.height_cm : null,
      });
      await clearState(msg.channel, msg.externalId);
      return [
        { text: '✅ Identidade atualizada.', parseMode: 'plain' },
        ...(await showProfile(ctx)),
      ];
    }
    if (['nao', 'não', 'n', 'no', 'cancelar', 'deixa como está'].includes(v)) {
      await clearState(msg.channel, msg.externalId);
      return [
        { text: 'Tudo bem, mantive como estava.', parseMode: 'plain' },
        ...(await showProfile(ctx)),
      ];
    }
    return [{ text: 'Responde com *Sim* ou *Não*.', parseMode: 'markdown', buttons: identityConfirm(answers).buttons }];
  }

  const step = stepById(stepId);
  if (!step) {
    await clearState(msg.channel, msg.externalId);
    return showProfile(ctx);
  }

  const parsed = step.parse(input);
  if ('error' in parsed) {
    return [{ text: parsed.error, parseMode: 'plain', buttons: step.buttons }];
  }

  answers[step.id] = parsed.value;
  const nextIndex = IDENTITY_SEQUENCE.indexOf(step.id) + 1;

  if (nextIndex < IDENTITY_SEQUENCE.length) {
    const next = IDENTITY_SEQUENCE[nextIndex]!;
    await setState(msg.channel, msg.externalId, `account:edit_identity.${next}`, { answers });
    return [askIdentityStep(next)];
  }

  await setState(msg.channel, msg.externalId, 'account:edit_identity.confirm', { answers });
  return [identityConfirm(answers)];
}

/**
 * Abre o portal da Stripe para o aluno ver faturas, trocar o cartão ou
 * cancelar sozinho — sem precisar falar com ninguém.
 */
export async function manageSubscription(ctx: StudentContext): Promise<OutboundMessage[]> {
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

export async function showProducts(ctx: StudentContext): Promise<OutboundMessage[]> {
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

export async function startCheckout(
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
export function confirmDeletion(): OutboundMessage[] {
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

export async function deleteMyData(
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
