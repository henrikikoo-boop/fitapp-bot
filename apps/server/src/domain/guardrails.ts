import type { Anamnesis, Student } from '../lib/db.js';
import { ageFromBirthDate, bodyMassIndex } from './nutrition.js';

/**
 * Guardrails da IA.
 *
 * A regra do produto é simples e não se negocia: a IA sugere, o profissional
 * valida. Onde não há profissional (aluno avulso), a IA só age dentro de uma
 * faixa segura e recusa qualquer caso que exija avaliação clínica.
 *
 * Este módulo é puro — sem I/O, sem banco. Isso o torna trivialmente testável,
 * e é a razão de a decisão de bloqueio viver aqui em vez de espalhada pelo bot.
 */

export type BlockReason =
  | 'no_anamnesis'
  | 'incomplete_anamnesis'
  | 'minor'
  | 'pregnancy'
  | 'eating_disorder_history'
  | 'chronic_condition'
  | 'medication'
  | 'extreme_bmi'
  | 'terms_not_accepted';

/**
 * Classificação formal do veredito (cadia-execution-plan.md, Sprint 12).
 *
 * `restricted`  — falta base para decidir (sem anamnese, anamnese incompleta
 *                 ou termos não aceitos). Nem o rastreio deve presumir dados
 *                 que ainda não existem.
 * `tracking_only` — a base existe, mas um bloqueio de saúde impede geração
 *                 automática (menor, gestação, TA, condição crônica,
 *                 medicação, IMC extremo). Peso, medidas e check-in seguem
 *                 liberados — só a prescrição automática para.
 * `professional_recommended` — geração liberada, mas há ressalvas (`cautions`)
 *                 que pedem atenção redobrada ou revisão profissional.
 * `standard`    — geração liberada sem ressalvas.
 */
export type SafetyMode = 'standard' | 'tracking_only' | 'professional_recommended' | 'restricted';

const ONBOARDING_GAP_BLOCKS: ReadonlySet<BlockReason> = new Set([
  'no_anamnesis', 'incomplete_anamnesis', 'terms_not_accepted',
]);

/** Deriva o SafetyMode a partir de blocks/cautions já calculados — não reavalia nada. */
export function deriveSafetyMode(verdict: { blocks: readonly BlockReason[]; cautions: readonly string[] }): SafetyMode {
  if (verdict.blocks.some((block) => ONBOARDING_GAP_BLOCKS.has(block))) return 'restricted';
  if (verdict.blocks.length > 0) return 'tracking_only';
  if (verdict.cautions.length > 0) return 'professional_recommended';
  return 'standard';
}

export interface GuardrailVerdict {
  /** true = a IA pode gerar. */
  allowed: boolean;
  /** Bloqueios absolutos. */
  blocks: BlockReason[];
  /** Não bloqueiam, mas entram no prompt e no aviso ao usuário. */
  cautions: string[];
  /** Texto pronto para o chat quando `allowed` é false. */
  message?: string;
  /** Classificação formal de `blocks`/`cautions` — ver `SafetyMode`. */
  safetyMode: SafetyMode;
}

const REFERRAL =
  'Para o seu caso, o certo é a avaliação de um profissional (nutricionista ou médico). ' +
  'Posso seguir registrando seu peso, medidas e check-ins normalmente — só não vou gerar ' +
  'dieta ou treino automaticamente.';

/**
 * Avalia se a IA pode gerar prescrição para este aluno.
 *
 * Bloqueios são intencionalmente conservadores: gestação, histórico de
 * transtorno alimentar, menor de idade, doença crônica, uso de medicação
 * contínua e IMC em extremo. Cada um destes é um caso em que um plano
 * automático pode causar dano real.
 */
export function evaluateAiEligibility(
  student: Student,
  anamnesis: Anamnesis | null,
): GuardrailVerdict {
  const blocks: BlockReason[] = [];
  const cautions: string[] = [];

  if (!student.terms_accepted_at || !student.health_disclaimer_ack_at ||
      ('data_processing_consent_at' in student && !student.data_processing_consent_at)) {
    blocks.push('terms_not_accepted');
  }

  if (!anamnesis) {
    blocks.push('no_anamnesis');
    return {
      allowed: false,
      blocks,
      cautions,
      message:
        'Antes de qualquer sugestão eu preciso da sua anamnese — é ela que torna o plano ' +
        'seguro e individual. Manda /anamnese que a gente faz em uns 3 minutos.',
      safetyMode: deriveSafetyMode({ blocks, cautions }),
    };
  }

  if (!anamnesis.completed_at) blocks.push('incomplete_anamnesis');
  if (!anamnesis.weight_kg || !anamnesis.activity_level || !anamnesis.goal ||
      !student.birth_date || !student.height_cm || !student.sex) {
    blocks.push('incomplete_anamnesis');
  }
  if (Object.keys(anamnesis.answers).length < 3 || anamnesis.training_days_per_week === null) {
    cautions.push('context_insufficient: alguns detalhes de rotina ainda não foram informados');
  }

  if (student.birth_date) {
    const age = ageFromBirthDate(student.birth_date);
    if (age < 18) blocks.push('minor');
    if (age >= 65) cautions.push('idoso (65+): priorizar proteína e segurança articular');
  }

  if (anamnesis.is_pregnant_or_breastfeeding) blocks.push('pregnancy');
  if (anamnesis.has_eating_disorder_history) blocks.push('eating_disorder_history');
  if (anamnesis.has_chronic_condition || anamnesis.chronic_conditions.length > 0) {
    blocks.push('chronic_condition');
  }
  if (anamnesis.takes_medication || anamnesis.medications.length > 0) {
    blocks.push('medication');
  }

  if (anamnesis.weight_kg && student.height_cm) {
    const bmi = bodyMassIndex(anamnesis.weight_kg, student.height_cm);
    if (bmi < 17 || bmi >= 35) blocks.push('extreme_bmi');
    else if (bmi < 18.5 || bmi >= 30) {
      cautions.push(`IMC ${bmi} fora da faixa de referência: ajustes graduais`);
    }
  }

  if (anamnesis.food_allergies.length > 0) {
    cautions.push(`alergias alimentares: ${anamnesis.food_allergies.join(', ')}`);
  }
  if (anamnesis.dietary_restrictions.length > 0) {
    cautions.push(`restrições: ${anamnesis.dietary_restrictions.join(', ')}`);
    if (anamnesis.dietary_restrictions.some((item) => !isMappedRestriction(item))) {
      cautions.push('restriction_not_mapped: existe uma restrição alimentar fora do catálogo seguro');
    }
  }
  if (anamnesis.injuries.length > 0) {
    cautions.push(`lesões/limitações: ${anamnesis.injuries.join(', ')}`);
  }

  const unique = [...new Set(blocks)];
  return {
    allowed: unique.length === 0,
    blocks: unique,
    cautions,
    message: unique.length > 0 ? buildBlockMessage(unique) : undefined,
    safetyMode: deriveSafetyMode({ blocks: unique, cautions }),
  };
}

function buildBlockMessage(blocks: BlockReason[]): string {
  if (blocks.includes('terms_not_accepted')) {
    return 'Antes de começar preciso do seu aceite dos termos e do aviso de saúde. Manda /comecar.';
  }
  if (blocks.includes('incomplete_anamnesis')) {
    return 'Sua anamnese está incompleta. Manda /anamnese para a gente terminar — ' +
      'sem ela eu não gero plano.';
  }
  if (blocks.includes('minor')) {
    return 'Para menores de 18 anos, dieta e treino precisam de acompanhamento profissional ' +
      'e autorização do responsável. ' + REFERRAL;
  }
  if (blocks.includes('pregnancy')) {
    return 'Gestação e amamentação mudam bastante as necessidades nutricionais. ' + REFERRAL;
  }
  if (blocks.includes('eating_disorder_history')) {
    return 'Pelo que você me contou no histórico, prescrição automática não é o caminho ' +
      'seguro aqui. ' + REFERRAL;
  }
  if (blocks.includes('extreme_bmi')) {
    return 'Seus dados estão numa faixa que pede acompanhamento presencial. ' + REFERRAL;
  }
  if (blocks.includes('chronic_condition') || blocks.includes('medication')) {
    return 'Você indicou condição de saúde ou medicação de uso contínuo — isso pode ' +
      'interagir com dieta e treino. ' + REFERRAL;
  }
  return REFERRAL;
}

function isMappedRestriction(value: string): boolean {
  return ['vegetariano', 'vegano', 'sem lactose', 'sem glúten', 'gluten-free', 'low fodmap', 'kosher', 'halal']
    .some((known) => value.toLocaleLowerCase('pt-BR').includes(known));
}

/** Aviso obrigatório no rodapé de todo plano gerado por IA. */
export const AI_DISCLAIMER = [
  '⚠️ *Importante*',
  'Esta sugestão foi gerada por inteligência artificial a partir da sua anamnese.',
  'Ela *não é* consulta, diagnóstico ou prescrição, e não substitui nutricionista,',
  'médico ou educador físico. Antes de começar, valide com um profissional.',
  'Se sentir dor, tontura, mal-estar ou qualquer sintoma incomum, pare e procure ajuda.',
].join('\n');

/** Versão curta, para o rodapé de mensagens já longas. */
export const AI_DISCLAIMER_SHORT =
  '⚠️ Sugestão gerada por IA a partir da sua anamnese. Não substitui avaliação profissional.';

/**
 * Sanidade do que o modelo devolveu. Mesmo com o prompt certo, um LLM pode
 * cuspir 900 kcal ou 12 séries de agachamento. Nada sai daqui sem passar.
 */
export function validateGeneratedDiet(
  plan: { target_kcal?: number | null; content: unknown },
  expectedKcal: number,
  absoluteRestrictions: string[] = [],
): string[] {
  const problems: string[] = [];
  const kcal = plan.target_kcal ?? 0;

  if (kcal < 1200) problems.push('alvo calórico abaixo de 1200 kcal');
  if (kcal > 5000) problems.push('alvo calórico acima de 5000 kcal');
  // Desvio grande do cálculo determinístico significa que o modelo ignorou o alvo.
  if (expectedKcal > 0 && Math.abs(kcal - expectedKcal) / expectedKcal > 0.25) {
    problems.push(`alvo calórico distante do calculado (${kcal} vs ${expectedKcal})`);
  }

  const content = plan.content as { meals?: unknown[] };
  if (!Array.isArray(content?.meals) || content.meals.length < 3) {
    problems.push('plano com menos de 3 refeições');
  }
  const forbidden = absoluteRestrictions.map((value) => value.toLocaleLowerCase('pt-BR')).filter(Boolean);
  if (forbidden.length && Array.isArray(content?.meals)) {
    for (const meal of content.meals as Array<{ items?: Array<{ food?: string }> }>) {
      for (const item of meal.items ?? []) {
        const food = item.food?.toLocaleLowerCase('pt-BR') ?? '';
        if (forbidden.some((restriction) => food.includes(restriction))) {
          problems.push('absolute restriction violation in generated diet');
        }
      }
    }
  }
  return problems;
}

export function validateGeneratedWorkout(
  plan: { content: unknown },
  trainingDaysPerWeek: number,
  injuries: string[] = [],
): string[] {
  const problems: string[] = [];
  const content = plan.content as { sessions?: { exercises?: Array<{ name?: unknown; sets?: unknown; notes?: unknown }> }[] };

  if (!Array.isArray(content?.sessions) || content.sessions.length === 0) {
    problems.push('plano sem sessões de treino');
    return problems;
  }
  if (content.sessions.length > trainingDaysPerWeek) {
    problems.push(
      `${content.sessions.length} sessões para ${trainingDaysPerWeek} dias disponíveis`,
    );
  }
  for (const [i, session] of content.sessions.entries()) {
    const count = Array.isArray(session.exercises) ? session.exercises.length : 0;
    if (count === 0) problems.push(`sessão ${i + 1} sem exercícios`);
    if (count > 12) problems.push(`sessão ${i + 1} com ${count} exercícios (excessivo)`);
    const totalSets = (session.exercises ?? []).reduce((sum, exercise) => sum + (typeof exercise.sets === 'number' ? exercise.sets : 0), 0);
    if (totalSets > 40) problems.push(`sessão ${i + 1} com volume acima de 40 séries`);
    for (const exercise of session.exercises ?? []) {
      const text = `${String(exercise.name ?? '')} ${String(exercise.notes ?? '')}`.toLocaleLowerCase('pt-BR');
      if (/(diagnóstico|diagnostico|medicamento|remédio|resultado garantido|perca \d|ganhe \d)/i.test(text)) {
        problems.push(`sessão ${i + 1} contém linguagem clínica ou promessa proibida`);
      }
      if (injuries.some((injury) => injury.trim() && text.includes(injury.toLocaleLowerCase('pt-BR')))) {
        problems.push(`sessão ${i + 1} contém exercício incompatível com limitação declarada`);
      }
    }
  }
  return problems;
}
