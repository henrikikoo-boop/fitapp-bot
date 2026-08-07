import { db, type DietMeal } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { ageAtDate } from '../domain/skinfolds.js';
import type { InboundMessage, OutboundMessage } from '../messaging/types.js';
import { clearState, getState, setState } from '../repos/conversation.js';
import { updateStudent, type StudentContext } from '../repos/students.js';
import {
  computeProgress, getCheckinOnDate, listCheckins, listMeasurements,
  recordMeasurement, recordSkinfoldAssessment,
  todayInTimezone, touchDailyMetricWeight, upsertCheckin,
} from '../repos/tracking.js';
import { logMetric, sumMetricToday } from '../repos/daily-metrics.js';
import { attachPhotoToToday, storeProgressPhoto } from '../repos/media.js';
import { scheduleNextCheckinReminder } from '../jobs/scheduler.js';
import { recordDomainEvent } from '../repos/domain-events.js';
import { recordAdherenceEvent, type AdherenceBarrier } from '../repos/adherence.js';
import { adherencePctFromLogs, listMealLogsForDate } from '../repos/meal-logs.js';
import { getActivePlan } from '../repos/plans.js';
import { BARRIER_BUTTONS, BARRIER_OPTIONS, parseBarrier } from './anamnesis.js';
import { mainMenu } from './menu.js';
import { startPhotoAssessment } from './photo-assessment.js';
import { ensureMealSlotKeys } from '../domain/meal-slots.js';

/** Abaixo disso, o check-in pergunta o que atrapalhou — acima, seguimos direto. */
const LOW_ADHERENCE_THRESHOLD = 80;

// -----------------------------------------------------------------------------
// Fotos de progresso
// -----------------------------------------------------------------------------

export async function handleProgressPhoto(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  const media = msg.media!;

  const { path } = await storeProgressPhoto(ctx.student.id, msg.channel, media.providerId);
  const total = await attachPhotoToToday(ctx.student.id, path);

  logger.info({ studentId: ctx.student.id, total }, 'foto de progresso guardada');

  const messages: OutboundMessage[] = [
    {
      text:
        total === 1
          ? '📸 Foto de progresso guardada! Ela fica visível só para você.'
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
// Peso, medidas e check-in
// -----------------------------------------------------------------------------

/** Ordem das perguntas de medida; cada uma é opcional via "pular". */
export const MEASURE_SEQUENCE = [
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

export function measurementChoice(): OutboundMessage {
  return {
    text: 'O que você quer registrar?',
    parseMode: 'plain',
    buttons: [
      { label: '📏 Medidas antropométricas', data: 'measure:anthropometric' },
      { label: '📐 Dobras subcutâneas (Pollock 7)', data: 'measure:skinfolds' },
    ],
  };
}

export async function startAnthropometric(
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

export function measurePrompt(step: (typeof MEASURE_SEQUENCE)[number]): OutboundMessage {
  return {
    text: `Informe ${step.label} em ${step.unit}:`,
    parseMode: 'plain',
    buttons: [{ label: 'Pular', data: 'measure:skip' }],
  };
}

export function parseStrictMeasurementNumber(input: string): number | null {
  const normalized = input.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

export async function continueMeasure(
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

  // Peso registrado fora do check-in (ex: /peso) também entra no snapshot
  // diário — a aderência semanal (Fase 5) não pode depender só do check-in.
  if (typeof values.weightKg === 'number') {
    void touchDailyMetricWeight(ctx.student.id, todayInTimezone(ctx.student.timezone), values.weightKg).catch((err) =>
      logger.warn({ err, studentId: ctx.student.id }, 'não consegui atualizar o snapshot diário de peso'),
    );
  }

  const summary = Object.entries(values)
    .map(([col, v]) => {
      const meta = MEASURE_SEQUENCE.find((m) => m.column === col)!;
      return `${meta.label}: ${v} ${meta.unit}`;
    })
    .join(' · ');

  // Estado leve (não um passo real da sequência de dobras) só para que um
  // "não" digitado aqui seja reconhecido como recusa em vez de cair no
  // "não entendi" — antes disso o estado já vinha limpo neste ponto.
  await setState(msg.channel, msg.externalId, 'skinfold.offer', { measurementId: measurement.id });

  const messages: OutboundMessage[] = [
    { text: `✅ Registrado — ${summary}`, parseMode: 'plain' },
    ...(await weightFeedback(ctx)),
  ];

  // Sugestão cruzada (PLANO_MELHORIAS_UX_TRACKING.md, Etapa 4): fora do /peso
  // isolado, quem só registrou medidas recebe convite para foto e reforço das
  // dobras. Best-effort — as leituras nunca derrubam o fluxo.
  if (!onlyWeight) {
    if (!(await hasRecentSkinfold(ctx.student.id))) {
      messages.push({
        text: '💡 As dobras subcutâneas (Pollock 7) são o que mais aumentam a precisão dessa estimativa.',
        parseMode: 'plain',
      });
    }
    if (!(await hasRecentPhotoAssessment(ctx.student.id))) {
      messages.push({
        text: '📸 Quer fazer a avaliação por foto também? Foto + medidas dá uma leitura mais completa.',
        parseMode: 'plain',
        buttons: [{ label: '📸 Avaliação por foto', data: 'menu:assessment' }],
      });
    }
  }

  messages.push({
    text: 'Também quer registrar as 7 dobras cutâneas de Pollock?',
    parseMode: 'plain',
    buttons: [
      { label: '📐 Registrar Pollock 7', data: `measure:skinfolds:${measurement.id}` },
      { label: 'Agora não', data: 'measure:skinfolds:decline' },
    ],
  });

  return messages;
}

export async function startSkinfolds(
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

/** Palavras livres que valem como "não" nos convites opcionais do fluxo de medidas. */
const DECLINE_WORDS = ['pular', 'skip', 'não', 'nao', 'n', 'cancelar', '-'];
/** Palavras livres que valem como "sim" — além do botão, que também chega aqui
 * porque o convite fica com estado ativo (necessário pro "não" funcionar). */
const ACCEPT_WORDS = ['sim', 's', 'ok', 'quero', 'bora', 'vamos'];

export async function continueSkinfold(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepKey: string,
  draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  // Convite pós-peso ("quer registrar Pollock 7?") — ainda não é um passo real
  // da sequência de dobras, só existe pra reconhecer a recusa em texto livre.
  // Como o estado fica ativo, o toque no botão "Registrar Pollock 7" também
  // passa por aqui (não pelo switch principal) — daí aceitar o próprio
  // callback data como sinal de "sim", junto das palavras livres.
  if (stepKey === 'offer') {
    // Botão da sugestão cruzada de foto chega aqui porque o lote pós-medidas
    // deixa o estado skinfold.offer ativo — encaminha em vez de "não entendi".
    if (input === 'menu:assessment') {
      await clearState(msg.channel, msg.externalId);
      return startPhotoAssessment(ctx, msg);
    }
    const normalized = input.trim().toLowerCase();
    const declined = input === 'measure:skinfolds:decline' || DECLINE_WORDS.includes(normalized);
    const accepted = input.startsWith('measure:skinfolds:') || ACCEPT_WORDS.includes(normalized);
    if (declined) {
      await clearState(msg.channel, msg.externalId);
      return [{ text: 'Sem problema, fica pra próxima.', parseMode: 'plain' }, mainMenu(ctx)];
    }
    if (accepted) {
      await clearState(msg.channel, msg.externalId);
      const measurementId = typeof draft.measurementId === 'string' ? draft.measurementId : undefined;
      return startSkinfolds(ctx, msg, measurementId);
    }
    // Mantém o convite ativo — não assume nem sim nem não de um texto que não
    // reconhece, só pede pra usar um dos botões (ou "não" mesmo, digitado).
    return [
      {
        text: 'Não entendi. Toca em "Registrar Pollock 7" ou "Agora não" — ou só manda "não".',
        parseMode: 'plain',
        buttons: [
          { label: '📐 Registrar Pollock 7', data: `measure:skinfolds:${draft.measurementId ?? ''}` },
          { label: 'Agora não', data: 'measure:skinfolds:decline' },
        ],
      },
    ];
  }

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

/** Há avaliação corporal por foto nos últimos ~7 dias? Só leitura, best-effort. */
async function hasRecentPhotoAssessment(studentId: string, days = 7): Promise<boolean> {
  try {
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const { data } = await db
      .from('body_assessments')
      .select('created_at')
      .eq('student_id', studentId)
      .gte('created_at', since)
      .limit(1)
      .maybeSingle();
    return data !== null && data !== undefined;
  } catch (err) {
    logger.debug({ err }, 'consulta de avaliação por foto recente falhou (ignorada)');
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

// -----------------------------------------------------------------------------
// Água (Etapa 2, PLANO_MELHORIAS_UX_TRACKING.md): apontamentos ao longo do
// dia, não uma pergunta única no check-in — o interessante de água é poder
// somar vários copos/garrafas conforme bebe, com um toque cada.
// -----------------------------------------------------------------------------

function formatMl(ml: number): string {
  return ml >= 1000 ? `${(ml / 1000).toFixed(ml % 1000 === 0 ? 0 : 1)} L` : `${ml} ml`;
}

const WATER_QUICK_ADD_BUTTONS = [
  { label: '+250 ml', data: 'water:add:250' },
  { label: '+500 ml', data: 'water:add:500' },
  { label: '+1 L', data: 'water:add:1000' },
  { label: 'Outro valor', data: 'water:add:custom' },
  { label: '✅ Pronto', data: 'menu:cat:today' },
];

export async function showWater(ctx: StudentContext): Promise<OutboundMessage[]> {
  const totalMl = await sumMetricToday(ctx.student.id, 'water_ml', ctx.student.timezone);
  const goalNote = totalMl >= 2000 ? ' — meta de 2 L batida hoje! 💧' : '';
  return [
    {
      text: `💧 *Água de hoje*\n\nTotal registrado: *${formatMl(totalMl)}*${goalNote}\n\nQuer adicionar mais, ou está pronto?`,
      parseMode: 'markdown',
      buttons: WATER_QUICK_ADD_BUTTONS,
    },
  ];
}

export async function addWater(
  ctx: StudentContext,
  msg: InboundMessage,
  ml: number,
): Promise<OutboundMessage[]> {
  await logMetric(ctx.student.id, 'water_ml', ml, 'quick_add');
  const totalMl = await sumMetricToday(ctx.student.id, 'water_ml', ctx.student.timezone);
  const goalNote = totalMl >= 2000 ? ' — meta de 2 L batida hoje! 💧' : '';
  return [
    {
      text:
        `💧 *+${formatMl(ml)}* registrado.\n\n` +
        `Total de hoje: *${formatMl(totalMl)}*${goalNote}\n\n` +
        'Quer adicionar mais, ou está pronto?',
      parseMode: 'markdown',
      buttons: WATER_QUICK_ADD_BUTTONS,
    },
  ];
}

export async function startWaterCustom(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  await setState(msg.channel, msg.externalId, 'water.custom', {});
  return [{ text: 'Quantos ml você quer adicionar? (ex: 300)', parseMode: 'plain' }];
}

export async function continueWaterCustom(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
): Promise<OutboundMessage[]> {
  const ml = parseStrictMeasurementNumber(input);
  if (ml === null || ml <= 0 || ml > 5000) {
    return [{ text: 'Preciso de um número de 1 a 5000 (em ml).', parseMode: 'plain' }];
  }
  await clearState(msg.channel, msg.externalId);
  return addWater(ctx, msg, ml);
}

/** Prompt de cada passo do check-in — usado tanto para começar um passo quanto
 * para retomar um wizard abandonado no meio (Etapa 2), sem repetir os passos
 * já respondidos nesta rodada. */
function checkinStepPrompt(stepKey: string): OutboundMessage | null {
  switch (stepKey) {
    case 'diet':
      return {
        text: 'Como foi sua aderência à dieta hoje?',
        parseMode: 'plain',
        buttons: [
          { label: '💯 100%', data: '100' },
          { label: '👍 ~75%', data: '75' },
          { label: '😐 ~50%', data: '50' },
          { label: '👎 ~25%', data: '25' },
        ],
      };
    case 'barrier':
      return {
        text: 'Tudo bem, dias assim acontecem. O que mais atrapalhou hoje?',
        parseMode: 'plain',
        buttons: BARRIER_BUTTONS,
      };
    case 'workout':
      return {
        text: 'Treinou hoje?',
        parseMode: 'plain',
        buttons: [
          { label: '✅ Treinei', data: 'sim' },
          { label: '❌ Não treinei', data: 'nao' },
          { label: '😴 Dia de descanso', data: 'descanso' },
        ],
      };
    case 'energy':
      return {
        text: 'Como está sua energia hoje, de 1 a 5?',
        parseMode: 'plain',
        buttons: [
          { label: '1 😴', data: '1' },
          { label: '2', data: '2' },
          { label: '3 🙂', data: '3' },
          { label: '4', data: '4' },
          { label: '5 🔥', data: '5' },
        ],
      };
    case 'water':
      return {
        text: 'Quantos litros de água você bebeu hoje? (ou manda *pular*, ou usa /agua pra ir somando aos poucos)',
        parseMode: 'markdown',
        buttons: [{ label: 'Pular', data: 'pular' }],
      };
    case 'sleep':
      return {
        text: 'Quantas horas você dormiu essa noite? (ou manda *pular*)',
        parseMode: 'markdown',
        buttons: [{ label: 'Pular', data: 'pular' }],
      };
    case 'notes':
      return {
        text: 'Quer deixar alguma observação? (ou manda *pular*)',
        parseMode: 'markdown',
        buttons: [{ label: 'Pular', data: 'pular' }],
      };
    default:
      return null;
  }
}

/** Etapa 8: se há meal_logs do dia, sugere % calculado no passo de dieta. */
async function dietCheckinPrompt(ctx: StudentContext): Promise<OutboundMessage> {
  const base = checkinStepPrompt('diet')!;
  try {
    const plan = await getActivePlan(ctx.student.id, 'diet');
    if (!plan) return base;
    const content = plan.content as { meals?: DietMeal[] };
    const meals = ensureMealSlotKeys(Array.isArray(content.meals) ? content.meals : []);
    if (!meals.length) return base;
    const today = todayInTimezone(ctx.student.timezone);
    const logs = await listMealLogsForDate(ctx.student.id, today);
    const pct = adherencePctFromLogs(meals, logs);
    if (pct == null) return base;
    return {
      text:
        `Pelos registros de refeição de hoje, a aderência ficaria por volta de *${pct}%*.\n\n` +
        'Confirma ou ajusta?',
      parseMode: 'markdown',
      buttons: [
        { label: `✅ ~${pct}%`, data: String(pct) },
        { label: '💯 100%', data: '100' },
        { label: '👍 ~75%', data: '75' },
        { label: '😐 ~50%', data: '50' },
        { label: '👎 ~25%', data: '25' },
      ],
    };
  } catch (err) {
    logger.warn({ err, studentId: ctx.student.id }, 'não consegui pré-preencher aderência do check-in');
    return base;
  }
}

/** Resumo curto do check-in já feito hoje, pra quando o aluno manda /checkin de novo. */
function checkinSummaryLine(existing: {
  diet_adherence_pct: number | null; workout_completed: boolean | null;
  energy_level: number | null; water_liters: number | null; sleep_hours: number | null;
}): string {
  const parts = [
    existing.diet_adherence_pct !== null ? `Aderência: ${existing.diet_adherence_pct}%` : null,
    existing.workout_completed === true ? 'Treino: concluído'
      : existing.workout_completed === false ? 'Treino: não treinou'
        : existing.workout_completed === null ? null : null,
    existing.energy_level !== null ? `Energia: ${existing.energy_level}/5` : null,
    existing.water_liters !== null ? `Água: ${existing.water_liters} L` : null,
    existing.sleep_hours !== null ? `Sono: ${existing.sleep_hours} h` : null,
  ].filter((p): p is string => p !== null);
  return parts.join(' · ');
}

async function startCheckinFresh(
  msg: InboundMessage,
  ctx: StudentContext,
): Promise<OutboundMessage[]> {
  await setState(msg.channel, msg.externalId, 'checkin.diet', {});
  return [await dietCheckinPrompt(ctx)];
}

/** Força reinício do check-in de hoje mesmo já completo (botão "Refazer tudo"). */
export async function restartCheckin(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  return startCheckinFresh(msg, ctx);
}

export async function startCheckin(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  // Wizard em andamento (inclusive um "Refazer tudo" abandonado no meio) tem
  // prioridade sobre o resumo de "já completo hoje" — senão um redo
  // interrompido fica pra sempre mostrando o resumo antigo e nunca retoma.
  const state = await getState(msg.channel, msg.externalId);
  if (state?.step.startsWith('checkin.')) {
    const stepKey = state.step.slice('checkin.'.length);
    const prompt = stepKey === 'diet'
      ? await dietCheckinPrompt(ctx)
      : checkinStepPrompt(stepKey);
    if (prompt) {
      return [{ text: 'Retomando seu check-in de onde você parou:', parseMode: 'plain' }, prompt];
    }
  }

  const today = todayInTimezone(ctx.student.timezone);
  const existing = await getCheckinOnDate(ctx.student.id, today);

  // Já tem check-in completo hoje (e nenhum wizard em andamento) — não repete
  // as perguntas, oferece refazer ou só mostra o que já foi registrado.
  if (existing && existing.diet_adherence_pct !== null && existing.energy_level !== null) {
    await clearState(msg.channel, msg.externalId);
    return [
      {
        text: `Você já fez o check-in de hoje.\n${checkinSummaryLine(existing)}\n\nQuer refazer tudo?`,
        parseMode: 'plain',
        buttons: [
          { label: '🔁 Refazer tudo', data: 'checkin:redo' },
          { label: '✅ Pronto', data: 'menu:main' },
        ],
      },
    ];
  }

  return startCheckinFresh(msg, ctx);
}

export async function continueCheckin(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepKey: string,
  draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  const data = (draft.data ?? {}) as Record<string, unknown>;

  const askWorkout = async (): Promise<OutboundMessage[]> => {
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
  };

  switch (stepKey) {
    case 'diet': {
      const pct = Number(input.replace(/\D/g, ''));
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        return [{ text: 'Escolhe uma das opções, ou manda um número de 0 a 100.', parseMode: 'plain' }];
      }
      data.dietAdherencePct = pct;

      // Aderência baixa é o sinal que importa para o loop de barreiras
      // (cadia-refactor.md §4/§8) — só perguntamos o motivo quando faz
      // sentido; um dia 100% não precisa de justificativa.
      if (pct < LOW_ADHERENCE_THRESHOLD) {
        await setState(msg.channel, msg.externalId, 'checkin.barrier', { data });
        return [
          {
            text: 'Tudo bem, dias assim acontecem. O que mais atrapalhou hoje?',
            parseMode: 'plain',
            buttons: BARRIER_BUTTONS,
          },
        ];
      }

      return askWorkout();
    }

    case 'barrier': {
      const parsed = parseBarrier(input);
      if ('error' in parsed) return [{ text: parsed.error, parseMode: 'plain', buttons: BARRIER_BUTTONS }];
      data.barrier = parsed.value;
      return askWorkout();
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
      await setState(msg.channel, msg.externalId, 'checkin.water', { data });

      // Quem já registrou água pelo /agua ao longo do dia não precisa
      // digitar tudo de novo aqui — só confirmar ou ajustar.
      const loggedMl = await sumMetricToday(ctx.student.id, 'water_ml', ctx.student.timezone);
      if (loggedMl > 0) {
        return [
          {
            text: `Você já registrou ${formatMl(loggedMl)} de água hoje pelo /agua. Confirma esse total?`,
            parseMode: 'plain',
            buttons: [
              { label: `✅ Usar ${formatMl(loggedMl)}`, data: 'checkin:water:use_logged' },
              { label: 'Pular', data: 'pular' },
            ],
          },
        ];
      }

      return [
        {
          text: 'Quantos litros de água você bebeu hoje? (ou manda *pular*, ou usa /agua pra ir somando aos poucos)',
          parseMode: 'markdown',
          buttons: [{ label: 'Pular', data: 'pular' }],
        },
      ];
    }

    // Água e sono são opcionais — quem não quer detalhar não deveria travar
    // no check-in por isso. A sequência de água em "Hábitos" (domain/progress.ts)
    // só existe se esses dois litros por dia forem gravados aqui.
    case 'water': {
      const v = input.trim().toLowerCase();
      if (input === 'checkin:water:use_logged') {
        const loggedMl = await sumMetricToday(ctx.student.id, 'water_ml', ctx.student.timezone);
        data.waterLiters = Number((loggedMl / 1000).toFixed(2));
      } else if (!['pular', 'skip', '-'].includes(v)) {
        const liters = parseStrictMeasurementNumber(input);
        if (liters === null || liters < 0 || liters > 15) {
          return [
            {
              text: 'Preciso de um número de 0 a 15 (em litros), ou *pular*.',
              parseMode: 'markdown',
              buttons: [{ label: 'Pular', data: 'pular' }],
            },
          ];
        }
        data.waterLiters = liters;
      }
      await setState(msg.channel, msg.externalId, 'checkin.sleep', { data });
      return [
        {
          text: 'Quantas horas você dormiu essa noite? (ou manda *pular*)',
          parseMode: 'markdown',
          buttons: [{ label: 'Pular', data: 'pular' }],
        },
      ];
    }

    case 'sleep': {
      const v = input.trim().toLowerCase();
      if (!['pular', 'skip', '-'].includes(v)) {
        const hours = parseStrictMeasurementNumber(input);
        if (hours === null || hours < 0 || hours > 24) {
          return [
            {
              text: 'Preciso de um número de 0 a 24 (em horas), ou *pular*.',
              parseMode: 'markdown',
              buttons: [{ label: 'Pular', data: 'pular' }],
            },
          ];
        }
        data.sleepHours = hours;
      }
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
      const dietAdherencePct = data.dietAdherencePct as number;
      const checkin = await upsertCheckin({
        studentId: ctx.student.id,
        referenceDate,
        dietAdherencePct,
        workoutCompleted: data.workoutCompleted as boolean | null,
        energyLevel: data.energyLevel as number,
        waterLiters: (data.waterLiters as number | undefined) ?? null,
        sleepHours: (data.sleepHours as number | undefined) ?? null,
        notes: (data.notes as string) ?? null,
      });
      await clearState(msg.channel, msg.externalId);

      // Eventos de domínio — falha aqui não pode derrubar o check-in que o
      // aluno já salvou; a leitura de aderência/progresso não deve travar
      // por causa de telemetria.
      void recordDomainEvent({
        eventType: 'checkin.completed',
        aggregateType: 'checkin',
        aggregateId: checkin.id,
        studentId: ctx.student.id,
        data: { referenceDate, dietAdherencePct },
      }).catch((err) => logger.warn({ err, studentId: ctx.student.id }, 'não consegui registrar checkin.completed'));

      const barrier = data.barrier as AdherenceBarrier | undefined;
      void recordAdherenceEvent({
        studentId: ctx.student.id,
        referenceDate,
        area: 'general',
        result: dietAdherencePct >= LOW_ADHERENCE_THRESHOLD ? 'completed' : dietAdherencePct > 0 ? 'partial' : 'missed',
        barrier: barrier ?? null,
        note: (data.notes as string | undefined) ?? null,
        source: 'checkin',
      }).catch((err) => logger.warn({ err, studentId: ctx.student.id }, 'não consegui registrar adherence_event'));

      // Treino só vira evento de aderência quando havia algo para cumprir —
      // descanso planejado (null) não é falha, então não entra na leitura.
      if (data.workoutCompleted !== null && data.workoutCompleted !== undefined) {
        void recordAdherenceEvent({
          studentId: ctx.student.id,
          referenceDate,
          area: 'training',
          result: data.workoutCompleted ? 'completed' : 'missed',
          barrier: !data.workoutCompleted ? (barrier ?? null) : null,
          source: 'checkin',
        }).catch((err) => logger.warn({ err, studentId: ctx.student.id }, 'não consegui registrar adherence_event de treino'));
      }

      // Cada check-in agenda o lembrete do dia seguinte, formando uma corrente.
      // Falha aqui não pode derrubar o check-in que o aluno acabou de fazer.
      void scheduleNextCheckinReminder(ctx.student.id, ctx.student.timezone, ctx.student.reminder_hour).catch((err) =>
        logger.warn({ err, studentId: ctx.student.id }, 'não consegui agendar o lembrete'),
      );

      // Respondeu — zera o contador de lembretes adaptativos (domain/reminders.ts).
      if (ctx.student.consecutive_missed_checkins > 0) {
        void updateStudent(ctx.student.id, { consecutive_missed_checkins: 0 }).catch((err) =>
          logger.warn({ err, studentId: ctx.student.id }, 'não consegui zerar o contador de lembretes'),
        );
      }

      const checkins = await listCheckins(ctx.student.id, 30);
      const stats = computeProgress(checkins, [], 30);

      // Feedback não punitivo (cadia-refactor.md §4): reconhece o dia difícil
      // sem culpa, e mostra que a barreira relatada teve serventia real.
      const barrierLabel = barrier ? BARRIER_OPTIONS.find((o) => o.value === barrier)?.label : undefined;
      const closing = dietAdherencePct >= LOW_ADHERENCE_THRESHOLD
        ? (stats.currentStreakDays > 1 ? `🔥 ${stats.currentStreakDays} dias seguidos. Continua assim.` : 'Primeiro passo dado. Amanhã tem mais.')
        : barrierLabel
          ? `Anotado: "${barrierLabel}" foi o que mais pesou hoje. Isso me ajuda a ajustar seu acompanhamento — não é sobre ter sido perfeito.`
          : 'Dias assim fazem parte. O que importa é continuar registrando.';

      return [
        {
          text: ['✅ *Check-in registrado!*', '', closing].join('\n'),
          parseMode: 'markdown',
        },
      ];
    }

    default:
      await clearState(msg.channel, msg.externalId);
      return [mainMenu(ctx)];
  }
}
