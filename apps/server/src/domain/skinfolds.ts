/**
 * Cálculo da equação de Jackson-Pollock de 7 dobras + Siri.
 *
 * As dobras são armazenadas em milímetros. A fórmula só possui coeficientes
 * validados para os grupos feminino e masculino; para `other` guardamos a
 * coleta, mas não inventamos um percentual de gordura.
 */

export type PollockSex = 'female' | 'male';

export interface Pollock7Input {
  chestMm: number;
  midaxillaryMm: number;
  tricepsMm: number;
  subscapularMm: number;
  abdominalMm: number;
  suprailiacMm: number;
  thighMm: number;
  ageYears: number;
  sex: PollockSex;
}

export interface Pollock7Result {
  sum7Mm: number;
  bodyDensity: number;
  estimatedBodyFatPct: number;
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function calculatePollock7(input: Pollock7Input): Pollock7Result {
  if (!Number.isInteger(input.ageYears) || input.ageYears < 10 || input.ageYears > 100) {
    throw new RangeError('idade para Pollock 7 deve estar entre 10 e 100 anos');
  }

  const sum7Mm =
    input.chestMm +
    input.midaxillaryMm +
    input.tricepsMm +
    input.subscapularMm +
    input.abdominalMm +
    input.suprailiacMm +
    input.thighMm;

  const density = input.sex === 'male'
    ? 1.112 - 0.00043499 * sum7Mm + 0.00000055 * sum7Mm ** 2 - 0.00028826 * input.ageYears
    : 1.097 - 0.00046971 * sum7Mm + 0.00000056 * sum7Mm ** 2 - 0.00012828 * input.ageYears;

  const estimatedBodyFatPct = 495 / density - 450;
  if (!Number.isFinite(density) || density <= 0 || !Number.isFinite(estimatedBodyFatPct)) {
    throw new RangeError('valores inválidos para o cálculo Pollock 7');
  }

  return {
    sum7Mm: round(sum7Mm, 1),
    bodyDensity: round(density, 5),
    estimatedBodyFatPct: round(estimatedBodyFatPct, 1),
  };
}

/** Idade completada na data da medição, sem depender do fuso do servidor. */
export function ageAtDate(birthDate: string | null, measuredAt = new Date()): number | null {
  if (!birthDate) return null;

  const birth = new Date(`${birthDate}T00:00:00Z`);
  if (Number.isNaN(birth.getTime())) return null;

  const measured = new Date(measuredAt);
  if (Number.isNaN(measured.getTime())) return null;

  let age = measured.getUTCFullYear() - birth.getUTCFullYear();
  const beforeBirthday =
    measured.getUTCMonth() < birth.getUTCMonth() ||
    (measured.getUTCMonth() === birth.getUTCMonth() && measured.getUTCDate() < birth.getUTCDate());
  if (beforeBirthday) age--;
  return age >= 0 ? age : null;
}
