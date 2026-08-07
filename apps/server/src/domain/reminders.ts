import type { CheckinCadence, CommunicationTone } from '../lib/db.js';

/**
 * Lembretes adaptativos (cadia-refactor.md §13 "canUseAdaptiveReminders",
 * cadia-execution-plan.md Fase 4/Sprint 17). Puro de propósito: quem decide
 * se hoje é dia de lembrar, e com que tom, é este módulo — jobs/scheduler.ts
 * só executa a decisão.
 */

/** A partir de quantos lembretes seguidos sem check-in o bot passa a espaçar em vez de insistir todo dia. */
export const BACKOFF_THRESHOLD = 3;

/**
 * `localDate` é a data já ajustada para o fuso do aluno (mesma convenção de
 * `jobs/scheduler.ts#nextLocalOccurrence`: um `Date` cujos campos UTC
 * representam o horário local).
 */
export function shouldRemindToday(cadence: CheckinCadence, localDate: Date, consecutiveMissed: number): boolean {
  const weekday = localDate.getUTCDay(); // 0=domingo .. 6=sábado

  // Insistir todo dia com quem já não responde afasta mais do que ajuda —
  // paridade do dia do mês dá um "dia sim, dia não" estável sem precisar de
  // mais estado além do contador que já temos.
  if (consecutiveMissed >= BACKOFF_THRESHOLD && localDate.getUTCDate() % 2 !== 0) return false;

  switch (cadence) {
    case 'daily': return true;
    case 'weekdays': return weekday >= 1 && weekday <= 5;
    case 'few_times_week': return weekday === 1 || weekday === 3 || weekday === 5; // seg/qua/sex
    default: return true;
  }
}

export interface ReminderMessage {
  text: string;
  buttons: { label: string; data: string }[];
}

const CHECKIN_BUTTON = { label: '✅ Fazer check-in', data: 'menu:checkin' };

/** Tom de comunicação escolhido no onboarding (bloco 5) — some quando o aluno some. */
export function buildReminderMessage(tone: CommunicationTone, consecutiveMissed: number): ReminderMessage {
  if (consecutiveMissed >= BACKOFF_THRESHOLD) {
    return {
      text: 'Faz um tempo que a gente não se fala por aqui. Sem pressão — quando puder, um check-in rápido já ajuda bastante a retomar.',
      buttons: [CHECKIN_BUTTON],
    };
  }
  switch (tone) {
    case 'direct':
      return { text: 'Check-in de hoje. Menos de um minuto.', buttons: [CHECKIN_BUTTON] };
    case 'motivational':
      return { text: 'Bora! Mais um check-in e sua sequência continua firme. 💪', buttons: [CHECKIN_BUTTON] };
    case 'friendly':
    default:
      return { text: 'Oi! A Cadia passa para lembrar do check-in de hoje. Leva menos de um minuto. 🙂', buttons: [CHECKIN_BUTTON] };
  }
}
