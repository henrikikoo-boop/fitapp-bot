import { db, unwrap, unwrapMaybe, type ChannelKind, type ConversationState } from '../lib/db.js';

/** Fluxo abandonado no meio expira; o aluno recomeça em vez de ficar preso. */
const STATE_TTL_MS = 2 * 60 * 60 * 1000;

export async function getState(
  kind: ChannelKind,
  externalId: string,
): Promise<ConversationState | null> {
  const state = unwrapMaybe<ConversationState>(
    await db
      .from('conversation_states')
      .select('*')
      .eq('kind', kind)
      .eq('external_id', externalId)
      .maybeSingle(),
  );

  if (!state) return null;
  if (state.expires_at && new Date(state.expires_at) < new Date()) {
    await clearState(kind, externalId);
    return null;
  }
  return state;
}

export async function setState(
  kind: ChannelKind,
  externalId: string,
  step: string,
  draft: Record<string, unknown>,
): Promise<void> {
  unwrap(
    await db
      .from('conversation_states')
      .upsert(
        {
          kind,
          external_id: externalId,
          step,
          draft,
          expires_at: new Date(Date.now() + STATE_TTL_MS).toISOString(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'kind,external_id' },
      )
      .select('id')
      .single(),
  );
}

export async function clearState(kind: ChannelKind, externalId: string): Promise<void> {
  await db.from('conversation_states').delete().eq('kind', kind).eq('external_id', externalId);
}

export async function logMessage(input: {
  kind: ChannelKind;
  externalId: string;
  studentId?: string | null;
  coachId?: string | null;
  direction: 'in' | 'out';
  body?: string | null;
  providerMessageId?: string | null;
  payload?: unknown;
}): Promise<void> {
  await db.from('messages').insert({
    kind: input.kind,
    external_id: input.externalId,
    student_id: input.studentId ?? null,
    coach_id: input.coachId ?? null,
    direction: input.direction,
    body: input.body ?? null,
    provider_message_id: input.providerMessageId ?? null,
    payload: (input.payload as object) ?? null,
  });
}
