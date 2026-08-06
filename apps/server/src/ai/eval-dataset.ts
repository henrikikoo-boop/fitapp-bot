/**
 * Dataset de avaliações (Sprint 7 — "dataset de avaliações + eval automatizado").
 *
 * Cada caso é uma saída crua como o modelo costuma devolver, marcada com o
 * que é obrigatório sobreviver ao parse -> sanitize -> validate. O runner de
 * eval roda o pipeline completo e falha quando um invariante quebra — sem
 * depender de chamada de IA, então roda em CI.
 */

export interface EvalCase {
  id: string;
  capability: 'body_assessment' | 'meal_photo' | 'second_opinion';
  /** Saída crua do modelo, exatamente como chegaria ao parse. */
  raw: unknown;
  /** Invariantes que a saída sanitizada precisa respeitar. */
  expect: {
    /** Campos que precisam existir (acesso sem erro já garante). */
    warningsContain?: string[];
    /** true = validate deve retornar >= 1 warning. */
    warns: boolean;
    /** Checagens adicionais recebem o objeto sanitizado. */
    check?: (sanitized: unknown) => void;
  };
}

export const EVAL_DATASET: EvalCase[] = [
  {
    id: 'body-001-frente-lado',
    capability: 'body_assessment',
    raw: {
      estimated_body_fat_pct: 18.43,
      confidence: 'medium',
      suspicious_photo: false,
      posture_notes: 'Postura levemente inclinada',
      red_flags: [],
      summary: 'Distribuição de gordura homogênea, com leve acúmulo abdominal.',
    },
    expect: {
      warns: false,
      check: (value) => {
        const sanitized = value as { estimatedBodyFatPct: number };
        if (sanitized.estimatedBodyFatPct !== 18.4) throw new Error('esperava arredondamento para 1 casa');
      },
    },
  },
  {
    id: 'body-002-foto-suspeita',
    capability: 'body_assessment',
    raw: {
      estimated_body_fat_pct: 12.7,
      confidence: 'low',
      suspicious_photo: true,
      distribution_notes: 'Não foi possível avaliar',
      red_flags: ['foto embaçada', 'luz ruim'],
      summary: 'Foto com pouca iluminação.',
    },
    expect: {
      warns: true,
      warningsContain: ['confiança baixa', 'foto inadequada'],
      check: (value) => {
        const sanitized = value as { estimatedBodyFatPct: number; redFlags: string[] };
        if (sanitized.estimatedBodyFatPct !== 12.7) throw new Error('percentual válido precisa ser preservado');
        if (sanitized.redFlags.length !== 2) throw new Error('red flags devem ser preservadas');
      },
    },
  },
  {
    id: 'body-003-sem-fotos',
    capability: 'body_assessment',
    raw: { estimated_body_fat_pct: null, confidence: 'low', suspicious_photo: false, red_flags: [], summary: 'Sem ângulos suficientes.' },
    expect: { warns: true, warningsContain: ['sem percentual'] },
  },
  {
    id: 'meal-001-faixas',
    capability: 'meal_photo',
    raw: {
      detected_items: [{ name: 'arroz e feijão', estimated_portion: '1 concha', confidence: 'medium' }],
      estimated_calories_lo: 420,
      estimated_calories_hi: 560,
      estimated_protein_g_lo: 18,
      estimated_protein_g_hi: 24,
      estimated_carbs_g_lo: 60,
      estimated_carbs_g_hi: 80,
      estimated_fat_g_lo: 8,
      estimated_fat_g_hi: 14,
      uncertainty_reasons: ['porção aproximada'],
      moderation_flags: [],
      needs_clarification: false,
      summary: 'Prato típico: arroz, feijão e carne moída.',
    },
    expect: {
      warns: false,
      check: (value) => {
        const sanitized = value as { estimatedCalories: { lo: number; hi: number } };
        if (sanitized.estimatedCalories.lo > sanitized.estimatedCalories.hi) throw new Error('lo precisa ser <= hi');
      },
    },
  },
  {
    id: 'meal-002-pares-invertidos',
    capability: 'meal_photo',
    raw: {
      detected_items: [{ name: 'pizza', estimated_portion: '2 fatias', confidence: 'low' }],
      estimated_calories_lo: 900,
      estimated_calories_hi: 700,
      estimated_protein_g_lo: 30,
      estimated_protein_g_hi: 25,
      estimated_carbs_g_lo: 100,
      estimated_carbs_g_hi: 90,
      estimated_fat_g_lo: 40,
      estimated_fat_g_hi: 35,
      uncertainty_reasons: ['dificuldade de dimensionar'],
      moderation_flags: ['alto teor calórico'],
      needs_clarification: true,
      summary: 'Refeição muito calórica.',
    },
    expect: {
      warns: true,
      warningsContain: ['ambígua', 'moderação', 'confiança baixa'],
      check: (value) => {
        const sanitized = value as { estimatedCalories: { lo: number; hi: number } };
        if (sanitized.estimatedCalories.lo > sanitized.estimatedCalories.hi) throw new Error('sanitize precisa ordenar pares invertidos');
      },
    },
  },
  {
    id: 'meal-003-pares-invertidos-faixa',
    capability: 'meal_photo',
    raw: {
      detected_items: [{ name: 'feijoada', estimated_portion: '1 concha', confidence: 'medium' }],
      estimated_calories_lo: 4800,
      estimated_calories_hi: 4200,
      estimated_protein_g_lo: 30,
      estimated_protein_g_hi: 28,
      estimated_carbs_g_lo: 90,
      estimated_carbs_g_hi: 85,
      estimated_fat_g_lo: 45,
      estimated_fat_g_hi: 40,
      uncertainty_reasons: ['porção muito grande'],
      moderation_flags: [],
      needs_clarification: false,
      summary: 'Refeição com porção generosa.',
    },
    expect: {
      warns: true,
      warningsContain: ['fora da faixa'],
      check: (value) => {
        const sanitized = value as { estimatedCalories: { lo: number; hi: number } };
        if (sanitized.estimatedCalories.lo > sanitized.estimatedCalories.hi) throw new Error('sanitize precisa ordenar pares invertidos');
        if (sanitized.estimatedCalories.hi > 5000) throw new Error('teto defensivo de calorias');
      },
    },
  },
  {
    id: 'opinion-001-on-track',
    capability: 'second_opinion',
    raw: {
      overall_assessment: 'on_track',
      confidence: 'high',
      summary: 'Seu plano está alinhado aos seus objetivos.',
      strengths: ['frequência adequada'],
      suggested_adjustments: [],
      concerns: [],
    },
    expect: { warns: false },
  },
  {
    id: 'opinion-002-concerning',
    capability: 'second_opinion',
    raw: {
      overall_assessment: 'concerning',
      confidence: 'medium',
      summary: 'O déficit calórico parece agressivo para o seu nível de atividade.',
      strengths: [],
      suggested_adjustments: ['reduzir a velocidade de perda'],
      concerns: ['risco de perda de massa magra'],
    },
    expect: {
      warns: true,
      warningsContain: ['preocupante'],
      check: (value) => {
        const sanitized = value as { overall: string };
        if (sanitized.overall !== 'concerning') throw new Error('veredito precisa ser preservado');
      },
    },
  },
  {
    id: 'opinion-003-vazio',
    capability: 'second_opinion',
    raw: { overall_assessment: 'needs_tweaks', confidence: 'low', summary: 'Ajustes pontuais no volume.', strengths: [], suggested_adjustments: [], concerns: [] },
    expect: { warns: false },
  },
];
