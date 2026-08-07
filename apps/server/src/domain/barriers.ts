import type { AdherenceBarrier } from '../repos/adherence.js';

/**
 * Catálogo único de barreiras (cadia-refactor.md §4/§8) — rótulo em
 * português e sugestão de primeiro passo pequeno. Usado no onboarding
 * (bloco 4), no follow-up de check-in (flows/tracking.ts) e no relatório
 * (domain/report-data.ts) — uma fonte, três lugares que precisam do mesmo
 * vocabulário.
 */
export const BARRIER_LABELS: Record<AdherenceBarrier, string> = {
  lack_of_time: 'Falta de tempo',
  lack_of_planning: 'Falta de planejamento',
  hunger: 'Fome fora de hora',
  cravings: 'Vontade de doce/besteira',
  social_events: 'Eventos sociais',
  weekends: 'Fins de semana',
  emotional_eating: 'Comer por emoção',
  food_cost: 'Custo da comida',
  limited_options: 'Poucas opções no dia a dia',
  travel: 'Viagens',
  forgetfulness: 'Esquecimento',
  low_motivation: 'Falta de motivação',
  unclear_plan: 'Plano pouco claro',
  other: 'Outro',
};

export const BARRIER_VALUES = Object.keys(BARRIER_LABELS) as AdherenceBarrier[];

export function barrierLabel(barrier: AdherenceBarrier): string {
  return BARRIER_LABELS[barrier];
}

/** Sugestão de primeiro passo pequeno, a partir da barreira declarada ou observada. */
const FIRST_COMMITMENT_BY_BARRIER: Record<AdherenceBarrier, string> = {
  lack_of_time: 'Nesta semana, escolha 1 refeição do dia para deixar pronta com antecedência.',
  lack_of_planning: 'Nesta semana, na noite anterior, decida em 1 minuto o que vai comer no dia seguinte.',
  hunger: 'Nesta semana, inclua uma fonte de proteína em pelo menos 2 refeições por dia.',
  cravings: 'Nesta semana, quando bater a vontade de comer besteira, espere 10 minutos antes de decidir.',
  social_events: 'Nesta semana, escolha com antecedência como vai lidar com o próximo evento social.',
  weekends: 'Nesta semana, faça pelo menos um check-in no sábado ou domingo.',
  emotional_eating: 'Nesta semana, antes de comer por impulso, registre em 1 frase o que você está sentindo.',
  food_cost: 'Nesta semana, escolha 2 receitas simples e baratas para intercalar.',
  limited_options: 'Nesta semana, identifique 1 opção viável no seu dia a dia e teste ela.',
  travel: 'Nesta semana, se for viajar, escolha com antecedência 1 opção saudável no trajeto.',
  forgetfulness: 'Nesta semana, responda pelo menos 3 dos lembretes que combinamos.',
  low_motivation: 'Nesta semana, o compromisso é só fazer o check-in — nada além disso.',
  unclear_plan: 'Nesta semana, o compromisso é me contar sempre que uma instrução não ficar clara.',
  other: 'Nesta semana, registre como foi cada dia, mesmo que não tenha sido perfeito.',
};

export function suggestFirstCommitment(barrier: AdherenceBarrier): string {
  return FIRST_COMMITMENT_BY_BARRIER[barrier];
}
