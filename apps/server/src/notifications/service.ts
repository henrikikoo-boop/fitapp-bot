import { features } from '../config.js';
import { metrics } from '../observability/metrics.js';
import { decidePush, recordPushDecision, safePushContent, type PushNotificationKind, type PushPolicy } from './policy.js';

export interface PushProvider {
  send(input: { token: string; title: string; body: string; data: { kind: PushNotificationKind } }): Promise<void>;
}

export async function deliverSafePush(input: {
  token: string;
  kind: PushNotificationKind;
  policy: PushPolicy;
  sentInLastHour?: number;
  provider?: PushProvider;
}): Promise<'sent' | 'skipped' | 'provider_unavailable'> {
  const decision = decidePush(input.policy, input.kind, new Date(), input.sentInLastHour ?? 0);
  recordPushDecision(decision);
  if (!decision.allowed) return 'skipped';
  if (!features.push || !input.provider) {
    metrics.increment('push_provider_unavailable_total');
    return 'provider_unavailable';
  }
  try {
    const content = safePushContent(input.kind);
    await input.provider.send({ token: input.token, ...content });
    metrics.increment('push_sent_total', { kind: input.kind });
    return 'sent';
  } catch {
    metrics.increment('push_provider_failures_total', { kind: input.kind });
    return 'provider_unavailable';
  }
}
