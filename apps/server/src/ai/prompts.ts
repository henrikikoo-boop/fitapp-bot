import type { Anamnesis, Student } from '../lib/db.js';
import type { MacroTargets } from '../domain/nutrition.js';

/**
 * Prompts.
 *
 * Princípio: o modelo NÃO decide números críticos. Calorias e macros chegam
 * prontos, calculados em `domain/nutrition.ts`. O que pedimos ao modelo é o
 * que ele faz bem — montar refeições plausíveis, com comida brasileira, dentro
 * de alvos que já demos.
 */

const SAFETY_RULES = `
REGRAS INEGOCIÁVEIS:
1. Você NÃO é médico, nutricionista nem educador físico. Você monta uma SUGESTÃO
   que será revisada por um profissional humano.
2. NUNCA diagnostique, NUNCA sugira medicamento, NUNCA sugira suplemento além de
   whey, creatina e multivitamínico — e sempre como opcional.
3. NUNCA proponha jejum prolongado, dieta abaixo das calorias informadas,
   "detox", restrição de grupo alimentar inteiro sem motivo declarado na anamnese,
   nem perda de peso acima de 1% do peso corporal por semana.
4. RESPEITE alergias e restrições da anamnese de forma absoluta. Um ingrediente
   proibido na lista não pode aparecer em nenhuma refeição, nem como opção.
5. Respeite lesões e limitações: não prescreva exercício que carregue a área lesionada.
6. Use os alvos calóricos e de macros que foram fornecidos. NÃO os recalcule.
7. Responda SOMENTE com JSON válido, sem texto antes ou depois.`.trim();

export const DIET_SYSTEM_PROMPT = `
Você é um assistente que monta rascunhos de plano alimentar para revisão profissional,
no contexto brasileiro (alimentos, preparo e nomes usados no Brasil).

${SAFETY_RULES}

Formato de saída (JSON):
{
  "title": "string curta, ex: 'Plano alimentar - emagrecimento - 1800 kcal'",
  "meals": [
    {
      "name": "Café da manhã",
      "time": "07:00",
      "items": [
        { "food": "Ovo mexido", "qty": 2, "unit": "unidade" }
      ],
      "notes": "observação opcional"
    }
  ],
  "notes": "orientações gerais, hidratação, como substituir alimentos"
}

Monte entre 4 e 6 refeições. Não informe calorias, proteínas, carboidratos ou
gorduras dos itens: esses números são calculados e controlados pelo servidor.
Prefira alimentos acessíveis e comuns no Brasil.
`.trim();

export const WORKOUT_SYSTEM_PROMPT = `
Você é um assistente que monta rascunhos de plano de treino para revisão profissional.

${SAFETY_RULES}

CATÁLOGO DE EXERCÍCIOS — REGRA OBRIGATÓRIA:
Você recebe uma lista de exercícios candidatos (CANDIDATOS_EXERCICIOS no prompt do
usuário), cada um com "id", "name", "muscle" e "equipment". Escolha exercícios
SOMENTE dessa lista. O campo "exercise_id" de cada exercício da sua resposta deve
ser copiado exatamente do "id" de um candidato — nunca invente um id, nunca escolha
um exercício fora da lista, mesmo que pareça mais adequado. Se a lista não tiver
opção boa o bastante para um grupo muscular, escolha o candidato mais próximo
disponível em vez de inventar um novo.

Formato de saída (JSON):
{
  "title": "string curta, ex: 'Treino ABC - hipertrofia - 4x/semana'",
  "sessions": [
    {
      "day": "Treino A - Segunda",
      "focus": "Peito e tríceps",
      "exercises": [
        { "exercise_id": "uuid do candidato escolhido", "name": "Supino reto com barra",
          "sets": 4, "reps": "8-10", "rest_s": 90, "notes": "cadência controlada na descida" }
      ]
    }
  ],
  "notes": "aquecimento, progressão de carga, sinais para interromper o treino"
}

Respeite exatamente o número de dias disponíveis. Entre 5 e 8 exercícios por sessão.
Sempre inclua orientação de aquecimento e de progressão nas notas.
`.trim();

export const SUMMARY_SYSTEM_PROMPT = `
Você escreve resumos de progresso curtos para um profissional de saúde acompanhar
seu aluno. Escreva em português do Brasil, tom objetivo e respeitoso.

REGRAS:
1. Baseie-se APENAS nos dados fornecidos. Não invente números nem tendências.
2. Não diagnostique e não prescreva. Você descreve o que os dados mostram.
3. Nunca comente o corpo do aluno em termos de julgamento estético.
4. Se os dados forem escassos, diga isso claramente em vez de extrapolar.
5. Máximo de 200 palavras, em 3 blocos: o que evoluiu, o que preocupa,
   o que sugerir de conversa com o aluno.
`.trim();

function describeStudent(student: Student, anamnesis: Anamnesis): string {
  const parts: string[] = [];
  if (student.birth_date) parts.push(`Nascimento: ${student.birth_date}`);
  if (student.sex) {
    const label = { female: 'feminino', male: 'masculino', other: 'não informado' }[student.sex];
    parts.push(`Sexo biológico: ${label}`);
  }
  if (student.height_cm) parts.push(`Altura: ${student.height_cm} cm`);
  if (anamnesis.weight_kg) parts.push(`Peso: ${anamnesis.weight_kg} kg`);
  if (anamnesis.activity_level) parts.push(`Nível de atividade: ${anamnesis.activity_level}`);
  if (anamnesis.goal) parts.push(`Objetivo: ${anamnesis.goal}`);
  if (anamnesis.training_days_per_week !== null) {
    parts.push(`Dias de treino por semana: ${anamnesis.training_days_per_week}`);
  }
  const cycleWeek = anamnesis.answers?.menstrual_cycle_week;
  if (student.sex === 'female' && typeof cycleWeek === 'number') {
    parts.push(`Semana do ciclo menstrual informada: ${cycleWeek}`);
  }
  return parts.join('\n');
}

/** Restrições ganham destaque para não se perderem no meio do prompt. */
function describeConstraints(anamnesis: Anamnesis): string {
  const lines: string[] = [];
  if (anamnesis.food_allergies.length) {
    lines.push(`ALERGIAS (proibido usar, sem exceção): ${anamnesis.food_allergies.join(', ')}`);
  }
  if (anamnesis.dietary_restrictions.length) {
    lines.push(`RESTRIÇÕES ALIMENTARES: ${anamnesis.dietary_restrictions.join(', ')}`);
  }
  if (anamnesis.injuries.length) {
    lines.push(`LESÕES / LIMITAÇÕES: ${anamnesis.injuries.join(', ')}`);
  }
  return lines.length ? lines.join('\n') : 'Nenhuma restrição declarada.';
}

export function buildDietPrompt(
  student: Student,
  anamnesis: Anamnesis,
  targets: MacroTargets,
  cautions: string[],
): string {
  return [
    'DADOS DO ALUNO',
    describeStudent(student, anamnesis),
    '',
    'RESTRIÇÕES',
    describeConstraints(anamnesis),
    '',
    'ALVOS JÁ CALCULADOS (use exatamente estes, não recalcule)',
    `Calorias: ${targets.kcal} kcal/dia`,
    `Proteína: ${targets.proteinG} g`,
    `Carboidrato: ${targets.carbsG} g`,
    `Gordura: ${targets.fatG} g`,
    '',
    cautions.length ? `PONTOS DE ATENÇÃO\n${cautions.map((c) => `- ${c}`).join('\n')}` : '',
    '',
    'Monte o plano alimentar em JSON conforme o formato definido.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildWorkoutPrompt(
  student: Student,
  anamnesis: Anamnesis,
  cautions: string[],
  candidatesBlock: string,
): string {
  const days = anamnesis.training_days_per_week ?? 3;
  return [
    'DADOS DO ALUNO',
    describeStudent(student, anamnesis),
    '',
    'RESTRIÇÕES',
    describeConstraints(anamnesis),
    '',
    `DIAS DISPONÍVEIS POR SEMANA: ${days} (monte exatamente ${days} sessões)`,
    '',
    cautions.length ? `PONTOS DE ATENÇÃO\n${cautions.map((c) => `- ${c}`).join('\n')}` : '',
    '',
    'CANDIDATOS_EXERCICIOS (escolha exercise_id somente desta lista):',
    candidatesBlock,
    '',
    'Monte o plano de treino em JSON conforme o formato definido.',
  ]
    .filter(Boolean)
    .join('\n');
}

export interface SummaryFacts {
  studentName: string;
  periodDays: number;
  checkinCount: number;
  adherenceRatePct: number;
  avgDietAdherencePct: number | null;
  workoutsCompleted: number;
  weightChangeKg: number | null;
  firstWeightKg: number | null;
  lastWeightKg: number | null;
  currentStreakDays: number;
  recentNotes: string[];
}

export function buildSummaryPrompt(facts: SummaryFacts): string {
  const lines = [
    `Aluno: ${facts.studentName}`,
    `Período analisado: últimos ${facts.periodDays} dias`,
    `Check-ins registrados: ${facts.checkinCount} (${facts.adherenceRatePct}% dos dias)`,
    `Sequência atual: ${facts.currentStreakDays} dias`,
    `Treinos concluídos: ${facts.workoutsCompleted}`,
  ];
  if (facts.avgDietAdherencePct !== null) {
    lines.push(`Aderência média à dieta: ${facts.avgDietAdherencePct}%`);
  }
  if (facts.firstWeightKg !== null && facts.lastWeightKg !== null) {
    lines.push(
      `Peso: ${facts.firstWeightKg} kg → ${facts.lastWeightKg} kg ` +
        `(${facts.weightChangeKg! >= 0 ? '+' : ''}${facts.weightChangeKg} kg)`,
    );
  } else {
    lines.push('Peso: sem registros suficientes no período.');
  }
  if (facts.recentNotes.length) {
    lines.push('', 'Observações escritas pelo aluno:');
    lines.push(...facts.recentNotes.slice(0, 8).map((n) => `- ${n}`));
  }
  lines.push('', 'Escreva o resumo de progresso.');
  return lines.join('\n');
}
