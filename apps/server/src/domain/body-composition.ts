/**
 * Composição corporal derivada do peso corporal e do percentual de gordura
 * estimado pelo método Jackson-Pollock 7 + Siri.
 *
 * Os nomes exibidos no produto seguem a terminologia técnica: peso corporal,
 * massa gorda e massa livre de gordura. Massa livre de gordura não é sinônimo
 * de massa muscular, pois também inclui água, ossos, órgãos e outros tecidos.
 */

export interface BodyCompositionInput {
  weightKg: number;
  bodyFatPct: number;
}

export interface BodyCompositionResult {
  weightKg: number;
  bodyFatPct: number;
  fatMassKg: number;
  fatFreeMassKg: number;
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function calculateBodyComposition(input: BodyCompositionInput): BodyCompositionResult {
  if (!Number.isFinite(input.weightKg) || input.weightKg <= 0) {
    throw new RangeError('peso corporal deve ser positivo');
  }
  if (!Number.isFinite(input.bodyFatPct) || input.bodyFatPct < 0 || input.bodyFatPct > 100) {
    throw new RangeError('percentual de gordura deve estar entre 0 e 100');
  }

  const fatMassKg = input.weightKg * (input.bodyFatPct / 100);
  return {
    weightKg: round(input.weightKg),
    bodyFatPct: round(input.bodyFatPct, 1),
    fatMassKg: round(fatMassKg),
    fatFreeMassKg: round(input.weightKg - fatMassKg),
  };
}
