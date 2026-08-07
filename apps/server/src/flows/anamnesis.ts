import type { ReplyButton } from '../messaging/types.js';
import type { AdherenceBarrier } from '../repos/adherence.js';
import { BARRIER_LABELS, BARRIER_VALUES } from '../domain/barriers.js';

/**
 * Catálogo único de barreiras (cadia-refactor.md §4/§8), a partir de
 * domain/barriers.ts — a mesma lista e os mesmos rótulos servem à pergunta
 * de onboarding (bloco 4), ao follow-up de check-in (flows/tracking.ts) e ao
 * relatório (domain/report-data.ts).
 */
export const BARRIER_OPTIONS: { label: string; value: AdherenceBarrier }[] =
  BARRIER_VALUES.map((value) => ({ label: BARRIER_LABELS[value], value }));

export const BARRIER_BUTTONS: ReplyButton[] = BARRIER_OPTIONS.map((o) => ({ label: o.label, data: `ans:${o.value}` }));

export function parseBarrier(raw: string): { value: AdherenceBarrier } | { error: string } {
  const v = raw.trim().toLowerCase().replace(/^ans:/, '');
  const match = BARRIER_OPTIONS.find((o) => o.value === v);
  if (match) return { value: match.value };
  return { error: 'Escolhe uma das opções.' };
}

/**
 * Questionário de anamnese, declarativo.
 *
 * Cada passo sabe se validar e como gravar a resposta. O motor do bot só
 * percorre a lista — não há um `if` por pergunta espalhado pelo handler, e
 * acrescentar pergunta é acrescentar um item aqui.
 */

export type AnswerValue = string | number | boolean | string[] | null;

export interface AnamnesisStep {
  id: string;
  prompt: string;
  /** Ausente = resposta livre digitada. */
  buttons?: ReplyButton[];
  /** Texto de ajuda mostrado quando a validação falha. */
  hint?: string;
  /** Converte a entrada crua; devolve `{ error }` para repetir a pergunta. */
  parse: (raw: string) => { value: AnswerValue } | { error: string };
  /** Coluna promovida em `anamneses`. Ausente = fica só no jsonb `answers`. */
  column?: string;
  /** Pula o passo conforme o que já foi respondido. */
  skipIf?: (answers: Record<string, AnswerValue>) => boolean;
  /** Seção de edição (Etapa 9): passos com a mesma `section` formam um bloco
   *  editável isolado no menu de `/anamnese` para quem já completou o wizard.
   *  Passos sem section (identidade e preferências) ficam fora do modo edição. */
  section?: string;
}

const YES_NO: ReplyButton[] = [
  { label: 'Sim', data: 'ans:sim' },
  { label: 'Não', data: 'ans:nao' },
];

function parseYesNo(raw: string): { value: boolean } | { error: string } {
  const v = raw.trim().toLowerCase().replace('ans:', '');
  if (['sim', 's', 'yes', 'y', '1'].includes(v)) return { value: true };
  if (['nao', 'não', 'n', 'no', '0'].includes(v)) return { value: false };
  return { error: 'Responde com *Sim* ou *Não*, por favor.' };
}

function parseNumber(
  min: number,
  max: number,
  label: string,
): (raw: string) => { value: number } | { error: string } {
  return (raw) => {
    // Aceita "72,5" e "72.5" — teclado brasileiro produz vírgula.
    const normalized = raw.trim().replace(',', '.').replace(/[^\d.]/g, '');
    const n = Number(normalized);
    if (!Number.isFinite(n)) return { error: `Preciso de um número para ${label}.` };
    if (n < min || n > max) {
      return { error: `${label} precisa estar entre ${min} e ${max}. Confere aí?` };
    }
    return { value: Number(n.toFixed(1)) };
  };
}

/**
 * Lista separada por vírgula. "não", "nenhuma", "-" viram lista vazia — é como
 * as pessoas de fato respondem, e tratar isso como texto livre poluiria o
 * prompt da IA com a palavra "nenhuma" na lista de alergias.
 */
function parseList(raw: string): { value: string[] } {
  const v = raw.trim().toLowerCase();
  if (['nao', 'não', 'nenhuma', 'nenhum', 'n', '-', 'no'].includes(v)) return { value: [] };
  return {
    value: raw
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .slice(0, 20),
  };
}

function parseChoice(
  options: Record<string, string>,
  errorMsg: string,
): (raw: string) => { value: string } | { error: string } {
  return (raw) => {
    const v = raw.trim().toLowerCase().replace(/^ans:/, '');
    if (v in options) return { value: options[v]! };
    // Também aceita o valor final, para quem digita em vez de tocar no botão.
    const byValue = Object.values(options).find((o) => o === v);
    if (byValue) return { value: byValue };
    return { error: errorMsg };
  };
}

function parseCycleWeek(raw: string): { value: number | null } | { error: string } {
  const value = raw.trim().toLowerCase().replace(/^ans:/, '');
  if (['nao sei', 'não sei', 'prefiro não informar', 'prefiro nao informar', 'irregular'].includes(value)) {
    return { value: null };
  }
  const week = Number(value.replace(/\D/g, ''));
  if (!Number.isInteger(week) || week < 1 || week > 5) {
    return { error: 'Escolha uma semana de 1 a 5, ou toque em “Não sei / prefiro não informar”.' };
  }
  return { value: week };
}

export const ANAMNESIS_STEPS: AnamnesisStep[] = [
  {
    id: 'full_name',
    prompt: 'Vamos começar. Qual é o seu nome completo?',
    parse: (raw) => {
      const name = raw.trim();
      if (name.length < 2) return { error: 'Me manda seu nome, por favor.' };
      return { value: name.slice(0, 120) };
    },
  },
  {
    id: 'birth_date',
    prompt: 'Qual sua data de nascimento? (formato DD/MM/AAAA)',
    hint: 'Exemplo: 15/03/1992',
    parse: (raw) => {
      const m = raw.trim().match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
      if (!m) return { error: 'Use o formato DD/MM/AAAA. Exemplo: 15/03/1992.' };
      const [, d, mo, y] = m;
      const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
      if (
        date.getUTCFullYear() !== Number(y) ||
        date.getUTCMonth() !== Number(mo) - 1 ||
        date.getUTCDate() !== Number(d)
      ) {
        return { error: 'Essa data não existe. Confere aí?' };
      }
      const age = (Date.now() - date.getTime()) / (365.25 * 86_400_000);
      if (age < 10 || age > 100) return { error: 'Essa data parece fora do esperado.' };
      return { value: date.toISOString().slice(0, 10) };
    },
  },
  {
    id: 'sex',
    prompt: 'Sexo biológico? (usamos só para o cálculo de gasto energético)',
    buttons: [
      { label: 'Feminino', data: 'ans:feminino' },
      { label: 'Masculino', data: 'ans:masculino' },
      { label: 'Prefiro não dizer', data: 'ans:outro' },
    ],
    parse: parseChoice(
      { feminino: 'female', masculino: 'male', outro: 'other', f: 'female', m: 'male' },
      'Escolhe uma das opções, por favor.',
    ),
  },
  {
    id: 'menstrual_cycle_week',
    prompt: 'Para ajustar melhor o acompanhamento: em que semana do ciclo menstrual você está?',
    buttons: [
      { label: 'Semana 1', data: 'ans:1' },
      { label: 'Semana 2', data: 'ans:2' },
      { label: 'Semana 3', data: 'ans:3' },
      { label: 'Semana 4', data: 'ans:4' },
      { label: 'Semana 5', data: 'ans:5' },
      { label: 'Não sei / prefiro não informar', data: 'ans:nao sei' },
    ],
    parse: parseCycleWeek,
    skipIf: (a) => a.sex !== 'female',
  },
  {
    id: 'height_cm',
    prompt: 'Qual sua altura em centímetros? (ex: 172)',
    parse: parseNumber(80, 260, 'a altura'),
  },
  {
    id: 'weight_kg',
    prompt: 'E seu peso atual em quilos? (ex: 74,5)',
    parse: parseNumber(25, 400, 'o peso'),
    column: 'weight_kg',
  },
  {
    id: 'goal',
    prompt: 'Qual é o seu objetivo principal?',
    buttons: [
      { label: 'Emagrecer', data: 'ans:emagrecer' },
      { label: 'Ganhar massa', data: 'ans:massa' },
      { label: 'Manter', data: 'ans:manter' },
      { label: 'Saúde geral', data: 'ans:saude' },
    ],
    parse: parseChoice(
      {
        emagrecer: 'fat_loss',
        massa: 'muscle_gain',
        manter: 'maintenance',
        saude: 'health',
        performance: 'performance',
      },
      'Escolhe um dos objetivos.',
    ),
    column: 'goal',
    section: 'goal',
  },
  {
    id: 'activity_level',
    prompt: 'Como é sua rotina de atividade física hoje?',
    buttons: [
      { label: 'Parado', data: 'ans:sedentario' },
      { label: 'Leve (1-3x)', data: 'ans:leve' },
      { label: 'Moderada (3-5x)', data: 'ans:moderada' },
      { label: 'Intensa (6-7x)', data: 'ans:intensa' },
    ],
    parse: parseChoice(
      {
        sedentario: 'sedentary',
        leve: 'light',
        moderada: 'moderate',
        intensa: 'high',
        atleta: 'athlete',
      },
      'Escolhe uma das opções.',
    ),
    column: 'activity_level',
    section: 'goal',
  },
  {
    id: 'training_days_per_week',
    prompt: 'Quantos dias por semana você consegue treinar? (0 a 7)',
    parse: (raw) => {
      const n = Number(raw.trim().replace(/\D/g, ''));
      if (!Number.isInteger(n) || n < 0 || n > 7) return { error: 'Um número de 0 a 7.' };
      return { value: n };
    },
    column: 'training_days_per_week',
    section: 'goal',
  },
  {
    id: 'has_chronic_condition',
    prompt:
      'Você tem alguma condição de saúde diagnosticada? ' +
      '(diabetes, hipertensão, tireoide, cardíaca, renal, etc.)',
    buttons: YES_NO,
    parse: parseYesNo,
    column: 'has_chronic_condition',
    section: 'health',
  },
  {
    id: 'chronic_conditions',
    prompt: 'Quais? Pode separar por vírgula.',
    parse: parseList,
    column: 'chronic_conditions',
    skipIf: (a) => a.has_chronic_condition !== true,
    section: 'health',
  },
  {
    id: 'takes_medication',
    prompt: 'Você usa algum medicamento de forma contínua?',
    buttons: YES_NO,
    parse: parseYesNo,
    column: 'takes_medication',
    section: 'health',
  },
  {
    id: 'medications',
    prompt: 'Quais medicamentos? Separe por vírgula.',
    parse: parseList,
    column: 'medications',
    skipIf: (a) => a.takes_medication !== true,
    section: 'health',
  },
  {
    id: 'food_allergies',
    prompt:
      'Tem alergia ou intolerância alimentar? Liste separando por vírgula, ' +
      'ou responda *não*.',
    parse: parseList,
    column: 'food_allergies',
    section: 'diet',
  },
  {
    id: 'dietary_restrictions',
    prompt:
      'Alguma restrição alimentar por escolha ou religião? ' +
      '(vegetariano, vegano, sem porco, etc.) Responda *não* se não houver.',
    parse: parseList,
    column: 'dietary_restrictions',
    section: 'diet',
  },
  {
    id: 'injuries',
    prompt:
      'Tem alguma lesão, dor crônica ou limitação de movimento? ' +
      'Liste separando por vírgula, ou responda *não*.',
    parse: parseList,
    column: 'injuries',
    section: 'health',
  },
  {
    id: 'is_pregnant_or_breastfeeding',
    prompt: 'Você está gestante ou amamentando?',
    buttons: YES_NO,
    parse: parseYesNo,
    column: 'is_pregnant_or_breastfeeding',
    // Pergunta feita só quando faz sentido biológico, para não soar aleatória.
    skipIf: (a) => a.sex !== 'female',
  },
  {
    id: 'has_eating_disorder_history',
    prompt:
      'Você tem ou já teve histórico de transtorno alimentar? ' +
      'Essa resposta fica em sigilo e serve para eu não sugerir nada que te faça mal.',
    buttons: YES_NO,
    parse: parseYesNo,
    column: 'has_eating_disorder_history',
    section: 'health',
  },

  // Bloco 2 — Objetivo (cadia-refactor.md §4). `goal` já está acima; isto é o
  // complemento que transforma o objetivo em algo verificável em 8 semanas.
  {
    id: 'success_definition',
    prompt:
      'Perfeito. Agora pensando um pouco à frente: o que faria você considerar que ' +
      'valeu a pena daqui a 8 semanas? Pode ser um número, uma sensação, uma roupa que ' +
      'volta a servir — o que for real para você.',
    hint: 'Não precisa ser perfeito, é só um norte para eu acompanhar o que importa.',
    parse: (raw) => {
      const text = raw.trim();
      if (text.length < 3) return { error: 'Me conta em poucas palavras o que seria sucesso para você.' };
      return { value: text.slice(0, 300) };
    },
    column: 'success_definition',
    section: 'commitment',
  },

  // Bloco 3 — Situação atual (cadia-refactor.md §4).
  {
    id: 'has_existing_plan',
    prompt: 'Você já segue algum plano de alimentação ou treino hoje?',
    buttons: YES_NO,
    parse: parseYesNo,
    column: 'has_existing_plan',
  },
  {
    id: 'existing_plan_source',
    prompt: 'Esse plano foi montado por você mesmo, por um profissional, ou veio de outro aplicativo?',
    buttons: [
      { label: 'Eu mesmo', data: 'ans:self' },
      { label: 'Profissional', data: 'ans:professional' },
      { label: 'Outro app', data: 'ans:app' },
      { label: 'Outro', data: 'ans:other' },
    ],
    parse: parseChoice(
      { 'eu mesmo': 'self', self: 'self', profissional: 'professional', professional: 'professional', 'outro app': 'app', app: 'app', outro: 'other', other: 'other' },
      'Escolhe uma das opções.',
    ),
    column: 'existing_plan_source',
    skipIf: (a) => a.has_existing_plan !== true,
  },
  {
    id: 'diet_attempt_duration',
    prompt: 'Há quanto tempo você tenta manter uma rotina de alimentação ou treino mais consistente?',
    buttons: [
      { label: 'Nunca tentei', data: 'ans:never' },
      { label: 'Menos de 1 mês', data: 'ans:less_than_month' },
      { label: '1 a 3 meses', data: 'ans:one_to_three_months' },
      { label: '3 a 6 meses', data: 'ans:three_to_six_months' },
      { label: 'Mais de 6 meses', data: 'ans:more_than_six_months' },
    ],
    parse: parseChoice(
      {
        never: 'never', less_than_month: 'less_than_month', one_to_three_months: 'one_to_three_months',
        three_to_six_months: 'three_to_six_months', more_than_six_months: 'more_than_six_months',
      },
      'Escolhe uma das opções.',
    ),
    column: 'diet_attempt_duration',
  },
  {
    id: 'meal_prep_minutes',
    prompt: 'Quanto tempo por dia você tem disponível para preparar suas refeições, em minutos? (0 se não cozinha)',
    parse: (raw) => {
      const n = Number(raw.trim().replace(/\D/g, ''));
      if (!Number.isInteger(n) || n < 0 || n > 240) return { error: 'Um número de 0 a 240 minutos.' };
      return { value: n };
    },
    column: 'meal_prep_minutes',
  },

  // Bloco 4 — Principal barreira (cadia-refactor.md §4). Mesmo catálogo de
  // adherence_events.barrier — a barreira declarada aqui vira o ponto de
  // partida para o que os check-ins vão observar depois.
  {
    id: 'primary_barrier',
    prompt: 'Pensando em tentativas anteriores: qual costuma ser a sua maior dificuldade para manter a rotina?',
    buttons: BARRIER_BUTTONS,
    parse: parseBarrier,
    column: 'primary_barrier',
  },

  // Bloco 5 — Preferências de acompanhamento (cadia-refactor.md §4). Estes
  // não têm `column`: não são fato pontual da anamnese, são estado vivo do
  // aluno — `splitAnswers` os roteia para `students`, não para `anamneses`.
  {
    id: 'checkin_cadence',
    prompt: 'Com que frequência você quer fazer check-in comigo?',
    buttons: [
      { label: 'Todo dia', data: 'ans:daily' },
      { label: 'Dias de semana', data: 'ans:weekdays' },
      { label: 'Só algumas vezes', data: 'ans:few_times_week' },
    ],
    parse: parseChoice(
      { daily: 'daily', 'todo dia': 'daily', weekdays: 'weekdays', 'dias de semana': 'weekdays', few_times_week: 'few_times_week' },
      'Escolhe uma das opções.',
    ),
  },
  {
    id: 'reminder_hour',
    prompt: 'Que horário costuma ser melhor para eu te lembrar? (0 a 23, ex: 19 para 19h)',
    parse: (raw) => {
      const n = Number(raw.trim().replace(/\D/g, ''));
      if (!Number.isInteger(n) || n < 0 || n > 23) return { error: 'Um horário de 0 a 23.' };
      return { value: n };
    },
  },
  {
    id: 'communication_tone',
    prompt: 'Como você prefere que eu fale com você no dia a dia?',
    buttons: [
      { label: 'Direto e objetivo', data: 'ans:direct' },
      { label: 'Amigável', data: 'ans:friendly' },
      { label: 'Motivacional', data: 'ans:motivational' },
    ],
    parse: parseChoice(
      { direct: 'direct', direto: 'direct', friendly: 'friendly', amigavel: 'friendly', amigável: 'friendly', motivational: 'motivational', motivacional: 'motivational' },
      'Escolhe uma das opções.',
    ),
  },
  {
    id: 'wants_weight_reminder',
    prompt: 'Quer que eu te lembre periodicamente de registrar o peso?',
    buttons: YES_NO,
    parse: parseYesNo,
  },
  {
    id: 'wants_weekly_summary',
    prompt: 'E um resumo semanal do seu progresso — quer receber?',
    buttons: YES_NO,
    parse: parseYesNo,
  },
  {
    id: 'wants_meal_reminder',
    prompt: 'Quer lembretes no horário das refeições do seu plano? (você pode mudar depois)',
    buttons: YES_NO,
    parse: parseYesNo,
  },
];

/**
 * Catálogo de seções editáveis da anamnese (Etapa 9). Cada seção agrupa os
 * passos que fazem sentido mudar com o tempo — a ordem preserva a sequência
 * original do wizard. Identidade (`full_name`, `birth_date`, `sex`,
 * `height_cm`) e preferências vivas ficam fora de propósito: não entram aqui.
 */
export interface AnamnesisSection {
  id: string;
  label: string;
  steps: string[];
}

export const ANAMNESIS_SECTIONS: AnamnesisSection[] = [
  {
    id: 'goal',
    label: '🎯 Objetivo e rotina',
    steps: ['goal', 'activity_level', 'training_days_per_week'],
  },
  {
    id: 'health',
    label: '🏥 Saúde',
    steps: [
      'has_chronic_condition', 'chronic_conditions',
      'takes_medication', 'medications',
      'injuries', 'has_eating_disorder_history',
    ],
  },
  {
    id: 'diet',
    label: '🍽️ Alimentação',
    steps: ['food_allergies', 'dietary_restrictions'],
  },
  {
    id: 'commitment',
    label: '💬 Meu compromisso',
    steps: ['success_definition'],
  },
];

/**
 * Próximo passo pendente de uma seção, na ordem do catálogo. Respeita o
 * `skipIf` de cada passo (avaliado contra as respostas já conhecidas, base +
 * edição atual) e ignora o que já foi respondido nesta sessão de edição.
 */
export function nextStepInSection(
  section: AnamnesisSection,
  answers: Record<string, AnswerValue>,
  done: Set<string>,
): AnamnesisStep | null {
  for (const stepId of section.steps) {
    if (done.has(stepId)) continue;
    const step = stepById(stepId);
    if (!step || step.skipIf?.(answers)) continue;
    return step;
  }
  return null;
}

export function nextStep(
  answers: Record<string, AnswerValue>,
  afterStepId?: string,
): AnamnesisStep | null {
  const startIndex = afterStepId
    ? ANAMNESIS_STEPS.findIndex((s) => s.id === afterStepId) + 1
    : 0;

  for (let i = startIndex; i < ANAMNESIS_STEPS.length; i++) {
    const step = ANAMNESIS_STEPS[i]!;
    if (step.skipIf?.(answers)) continue;
    return step;
  }
  return null;
}

export function stepById(id: string): AnamnesisStep | undefined {
  return ANAMNESIS_STEPS.find((s) => s.id === id);
}

export function progressLabel(currentStepId: string): string {
  const total = ANAMNESIS_STEPS.length;
  const index = ANAMNESIS_STEPS.findIndex((s) => s.id === currentStepId) + 1;
  return `_(${index}/${total})_`;
}

/**
 * Separa as respostas entre colunas de `anamneses`, campos de `students` e o
 * resto, que fica no jsonb. Os três destinos existem porque nome, nascimento,
 * sexo e altura pertencem ao aluno, não à anamnese — mudam de lugar diferente.
 */
export function splitAnswers(answers: Record<string, AnswerValue>): {
  studentPatch: Record<string, AnswerValue>;
  anamnesisColumns: Record<string, AnswerValue>;
  raw: Record<string, AnswerValue>;
} {
  const STUDENT_FIELDS = new Set([
    'full_name', 'birth_date', 'sex', 'height_cm',
    // Bloco 5: preferências vivas do aluno, não fato pontual da anamnese.
    'checkin_cadence', 'reminder_hour', 'communication_tone', 'wants_weight_reminder', 'wants_weekly_summary', 'wants_meal_reminder',
  ]);
  const studentPatch: Record<string, AnswerValue> = {};
  const anamnesisColumns: Record<string, AnswerValue> = {};

  for (const [key, value] of Object.entries(answers)) {
    if (STUDENT_FIELDS.has(key)) {
      studentPatch[key] = value;
      continue;
    }
    const step = stepById(key);
    if (step?.column) anamnesisColumns[step.column] = value;
  }

  return { studentPatch, anamnesisColumns, raw: answers };
}
