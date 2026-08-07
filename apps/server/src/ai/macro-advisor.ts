import type { Anamnesis, Student } from '../lib/db.js';
import { DomainError } from '../lib/errors.js';
import { evaluateAiEligibility } from '../domain/guardrails.js';
import { computeDailyMacroBudget, resolveDailyMacroTarget, type DailyMacroBudget } from '../domain/macro-budget.js';
import { getActivePlan } from '../repos/plans.js';
import { sumMealPhotosToday, todayInTimezone } from '../repos/tracking.js';
import { canUseAi } from '../billing/plans.js';
import { withProviderReservation } from '../billing/ai-gate.js';
import { resolveOperationId } from './operation-id.js';
import { AiUnavailableError, chatCompletion, isWithinDailyBudget, isWithinStudentMonthlyBudget, logGeneration } from './client.js';

/**
 * Consultor de macros conversacional (cadia-execution-plan.md, Fase 4 —
 * "getDailyMacroBudget"). Exclusivo do plano Plus.
 *
 * O orçamento do dia (alvo, consumido, restante) é calculado por
 * domain/macro-budget.ts — determinístico, sem IA. O modelo só recebe esse
 * resultado pronto e a pergunta em texto livre do aluno ("posso comer um
 * doce hoje?", "troquei a janta por pizza, como ficou meu dia?") e narra uma
 * resposta — nunca refaz a conta sozinho.
 */
export const MACRO_ADVISOR_SYSTEM_PROMPT = `Você é um assistente de nutrição que ajuda um aluno a entender o quanto ainda cabe no orçamento de macros do dia.

Regras:
- Os números de alvo/consumido/restante do dia já vêm calculados e são a
  única fonte de verdade — nunca calcule kcal ou macros por conta própria,
  nunca contradiga os números fornecidos.
- Se o restante for pequeno ou já tiver estourado, seja honesto sem ser
  alarmista: sugira o que é razoável dentro do que sobrou, ou reconheça o
  excesso sem tom de culpa.
- Não invente informação nutricional de alimentos específicos que não foi
  fornecida — fale em termos aproximados ("isso costuma ter uma faixa de
  X a Y kcal") quando não houver dado exato.
- Nunca dê conselho médico. Se a pergunta sugerir um problema de saúde, oriente
  a buscar um profissional.
- Responda em português, direto, em no máximo 4 frases.`;

export interface MacroAdvisorResult {
  answer: string;
  budget: DailyMacroBudget;
}

function buildUserPrompt(question: string, budget: DailyMacroBudget): string {
  return [
    `Pergunta do aluno: "${question}"`,
    '',
    'Orçamento de hoje (já calculado, não recalcule):',
    `- Alvo: ${budget.target.kcal} kcal, ${budget.target.proteinG} g proteína, ${budget.target.carbsG} g carboidrato, ${budget.target.fatG} g gordura.`,
    `- Já consumido (estimado por fotos de refeição registradas): ${budget.consumed.kcal} kcal, ${budget.consumed.proteinG} g proteína, ${budget.consumed.carbsG} g carboidrato, ${budget.consumed.fatG} g gordura.`,
    `- Restante: ${budget.remaining.kcal} kcal, ${budget.remaining.proteinG} g proteína, ${budget.remaining.carbsG} g carboidrato, ${budget.remaining.fatG} g gordura.`,
    budget.exceeded ? '- O aluno já ultrapassou pelo menos um dos alvos hoje.' : '',
  ].filter(Boolean).join('\n');
}

export async function answerMacroQuestion(input: {
  student: Student;
  anamnesis: Anamnesis | null;
  question: string;
  operationId?: string;
}): Promise<MacroAdvisorResult> {
  const { student } = input;

  if (!(await canUseAi(student))) {
    throw new DomainError('O consultor de macros é um recurso do plano Plus.');
  }

  const verdict = evaluateAiEligibility(student, input.anamnesis);
  if (!verdict.allowed) {
    throw new DomainError(verdict.message ?? 'Essa função não está liberada para você agora.');
  }

  const activePlan = await getActivePlan(student.id, 'diet');
  const target = resolveDailyMacroTarget(student, input.anamnesis, activePlan);
  if (!target) {
    throw new DomainError('Ainda preciso da sua anamnese completa (peso, altura, atividade, objetivo) para calcular seu orçamento do dia.');
  }

  const referenceDate = todayInTimezone(student.timezone);
  const consumed = await sumMealPhotosToday(student.id, referenceDate, student.timezone);
  const budget = computeDailyMacroBudget(target, consumed);

  if (!(await isWithinDailyBudget())) {
    throw new AiUnavailableError('O limite diário de uso da IA foi atingido. Tente novamente amanhã.');
  }
  if (!(await isWithinStudentMonthlyBudget(student.id))) {
    throw new AiUnavailableError('O limite mensal de custo de IA do seu plano foi atingido. Ele renova no próximo ciclo.');
  }

  const userPrompt = buildUserPrompt(input.question, budget);
  const operationId = resolveOperationId(input.operationId);
  const result = await withProviderReservation(
    { studentId: student.id, capability: 'ai_generation', quotaKey: 'ai_chat', units: 1, operationId },
    () => chatCompletion(
      [
        { role: 'system', content: MACRO_ADVISOR_SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
      { temperature: 0.4, maxTokens: 400, operationId },
    ),
  );

  await logGeneration({
    studentId: student.id,
    purpose: 'macro_advisor',
    systemPrompt: MACRO_ADVISOR_SYSTEM_PROMPT,
    userPrompt,
    result,
    reviewStatus: 'auto_released',
    operationId,
    decision: 'allow',
  });

  return { answer: result.text.trim(), budget };
}
