import { features } from '../config.js';
import { metrics } from '../observability/metrics.js';

export type PushNotificationKind = 'message' | 'urgent' | 'ai_ready' | 'risk_digest' | 'agenda' | 'daily_summary' | 'publication';

export interface PushPolicy {
  enabled: boolean;
  kindEnabled: boolean;
  timezone: string;
  businessHoursStart: string;
  businessHoursEnd: string;
  quietHoursStart: string;
  quietHoursEnd: string;
  classModeUntil: string | null;
  groupingWindowMinutes: number;
  maxPerHour: number;
}

export type PushDecision =
  | { allowed: true; groupKey: string }
  | { allowed: false; reason: 'kill_switch' | 'disabled' | 'kind_disabled' | 'quiet_hours' | 'outside_business_hours' | 'class_mode' | 'frequency_limit' };

export const DEFAULT_STUDENT_PUSH_POLICY: PushPolicy = {
  enabled: true,
  kindEnabled: true,
  timezone: 'America/Sao_Paulo',
  businessHoursStart: '08:00',
  businessHoursEnd: '20:00',
  quietHoursStart: '20:00',
  quietHoursEnd: '08:00',
  classModeUntil: null,
  groupingWindowMinutes: 30,
  maxPerHour: 3,
};

function minutes(value: string): number {
  const [hour = 0, minute = 0] = value.split(':').map(Number);
  return hour * 60 + minute;
}

function inWindow(now: Date, timezone: string, start: string, end: string): boolean {
  const local = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const current = minutes(local);
  const from = minutes(start);
  const to = minutes(end);
  return from <= to ? current >= from && current < to : current >= from || current < to;
}

export function decidePush(policy: PushPolicy, kind: PushNotificationKind, now = new Date(), sentInLastHour = 0): PushDecision {
  if (!features.push) return { allowed: false, reason: 'kill_switch' };
  if (!policy.enabled) return { allowed: false, reason: 'disabled' };
  if (!policy.kindEnabled) return { allowed: false, reason: 'kind_disabled' };
  if (policy.classModeUntil && new Date(policy.classModeUntil).getTime() > now.getTime()) return { allowed: false, reason: 'class_mode' };
  if (inWindow(now, policy.timezone, policy.quietHoursStart, policy.quietHoursEnd)) return { allowed: false, reason: 'quiet_hours' };
  if (!inWindow(now, policy.timezone, policy.businessHoursStart, policy.businessHoursEnd)) return { allowed: false, reason: 'outside_business_hours' };
  if (sentInLastHour >= policy.maxPerHour) return { allowed: false, reason: 'frequency_limit' };
  return { allowed: true, groupKey: `${kind}:${Math.floor(now.getTime() / (policy.groupingWindowMinutes * 60_000))}` };
}

/**
 * Push copy is selected from a closed set. Callers cannot put a name, prompt,
 * plan text, symptom, measurement or other clinical content in a push.
 */
export function safePushContent(kind: PushNotificationKind): { title: string; body: string; data: { kind: PushNotificationKind } } {
  const content: Record<PushNotificationKind, { title: string; body: string }> = {
    message: { title: 'Nova atualização', body: 'Você tem uma nova atualização no app.' },
    urgent: { title: 'Ação necessária', body: 'Há uma atualização importante no app.' },
    ai_ready: { title: 'Revisão disponível', body: 'Há um item aguardando revisão no app.' },
    risk_digest: { title: 'Resumo disponível', body: 'Seu resumo está disponível no app.' },
    agenda: { title: 'Agenda atualizada', body: 'Sua agenda tem uma nova atualização.' },
    daily_summary: { title: 'Resumo do dia', body: 'Seu resumo do dia está disponível no app.' },
    publication: { title: 'Novo conteúdo disponível', body: 'Há novo conteúdo disponível no app.' },
  };
  return { ...content[kind], data: { kind } };
}

export function recordPushDecision(decision: PushDecision): void {
  metrics.increment(decision.allowed ? 'push_allowed_total' : 'push_skipped_total', decision.allowed ? {} : { reason: decision.reason });
}
