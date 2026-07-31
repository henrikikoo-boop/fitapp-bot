import type { ReplyButton } from '../messaging/types.js';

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
  },
  {
    id: 'has_chronic_condition',
    prompt:
      'Você tem alguma condição de saúde diagnosticada? ' +
      '(diabetes, hipertensão, tireoide, cardíaca, renal, etc.)',
    buttons: YES_NO,
    parse: parseYesNo,
    column: 'has_chronic_condition',
  },
  {
    id: 'chronic_conditions',
    prompt: 'Quais? Pode separar por vírgula.',
    parse: parseList,
    column: 'chronic_conditions',
    skipIf: (a) => a.has_chronic_condition !== true,
  },
  {
    id: 'takes_medication',
    prompt: 'Você usa algum medicamento de forma contínua?',
    buttons: YES_NO,
    parse: parseYesNo,
    column: 'takes_medication',
  },
  {
    id: 'medications',
    prompt: 'Quais medicamentos? Separe por vírgula.',
    parse: parseList,
    column: 'medications',
    skipIf: (a) => a.takes_medication !== true,
  },
  {
    id: 'food_allergies',
    prompt:
      'Tem alergia ou intolerância alimentar? Liste separando por vírgula, ' +
      'ou responda *não*.',
    parse: parseList,
    column: 'food_allergies',
  },
  {
    id: 'dietary_restrictions',
    prompt:
      'Alguma restrição alimentar por escolha ou religião? ' +
      '(vegetariano, vegano, sem porco, etc.) Responda *não* se não houver.',
    parse: parseList,
    column: 'dietary_restrictions',
  },
  {
    id: 'injuries',
    prompt:
      'Tem alguma lesão, dor crônica ou limitação de movimento? ' +
      'Liste separando por vírgula, ou responda *não*.',
    parse: parseList,
    column: 'injuries',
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
      'Última e mais delicada: você tem ou já teve histórico de transtorno alimentar? ' +
      'Essa resposta fica em sigilo e serve para eu não sugerir nada que te faça mal.',
    buttons: YES_NO,
    parse: parseYesNo,
    column: 'has_eating_disorder_history',
  },
];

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
  const STUDENT_FIELDS = new Set(['full_name', 'birth_date', 'sex', 'height_cm']);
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
