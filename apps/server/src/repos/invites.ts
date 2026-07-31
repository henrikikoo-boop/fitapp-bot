import crypto from 'node:crypto';
import { db, unwrap, unwrapMaybe, type Coach } from '../lib/db.js';
import { DomainError } from '../lib/errors.js';

export type InviteKind = 'coach_link' | 'student_invite';

export interface InviteCode {
  id: string;
  code: string;
  kind: InviteKind;
  coach_id: string;
  redeemed_by_student_id: string | null;
  expires_at: string;
  redeemed_at: string | null;
  created_at: string;
}

/**
 * Alfabeto sem caracteres ambíguos: nada de O/0, I/1/l. O código é ditado por
 * telefone e digitado no celular — confundir zero com O custa um suporte.
 */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const TTL_MS = 7 * 24 * 60 * 60 * 1000;

function generateCode(): string {
  // randomInt em vez de Math.random: código de convite dá acesso à carteira
  // de um coach, então não pode ser previsível.
  return Array.from({ length: CODE_LENGTH }, () =>
    ALPHABET[crypto.randomInt(ALPHABET.length)],
  ).join('');
}

export async function createInvite(coachId: string, kind: InviteKind): Promise<InviteCode> {
  // Colisão é improvável (31^8 ≈ 8.5e11) mas o índice único é a verdade;
  // três tentativas cobrem qualquer azar sem laço infinito.
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await db
      .from('invite_codes')
      .insert({
        code: generateCode(),
        kind,
        coach_id: coachId,
        expires_at: new Date(Date.now() + TTL_MS).toISOString(),
      })
      .select('*')
      .single();

    if (!error) return data as InviteCode;
    if ((error as { code?: string }).code !== '23505') {
      throw new Error(`db: ${(error as { message?: string }).message}`);
    }
  }
  throw new Error('não consegui gerar um código de convite');
}

/**
 * Normaliza o que o usuário digitou.
 *
 * As pessoas mandam o código em minúsculas, com espaço no meio ou com hífen
 * copiado de onde leram. Devolve null quando o resultado não tem o formato de
 * um código — assim a consulta ao banco nem acontece.
 */
export function normalizeInviteCode(raw: string): string | null {
  const normalized = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalized.length !== CODE_LENGTH) return null;

  // Um caractere fora do alfabeto significa erro de digitação, não código
  // válido: rejeitar aqui dá mensagem melhor que "não encontrado".
  if (![...normalized].every((c) => ALPHABET.includes(c))) return null;

  return normalized;
}

/**
 * Busca um convite aberto e válido. Não marca como usado — quem resgata
 * decide isso depois de aplicar o efeito, para não queimar o código se a
 * etapa seguinte falhar.
 */
export async function findOpenInvite(code: string): Promise<InviteCode | null> {
  const normalized = normalizeInviteCode(code);
  if (!normalized) return null;

  const invite = unwrapMaybe<InviteCode>(
    await db
      .from('invite_codes')
      .select('*')
      .eq('code', normalized)
      .is('redeemed_at', null)
      .maybeSingle(),
  );

  if (!invite) return null;
  if (new Date(invite.expires_at) < new Date()) return null;
  return invite;
}

/**
 * Marca o convite como usado, de forma atômica.
 *
 * O `.is('redeemed_at', null)` no update é o que impede dois alunos de
 * resgatarem o mesmo código ao mesmo tempo: o segundo não encontra linha.
 */
export async function redeemInvite(inviteId: string, studentId: string | null): Promise<boolean> {
  const rows = unwrap<{ id: string }[]>(
    await db
      .from('invite_codes')
      .update({
        redeemed_at: new Date().toISOString(),
        redeemed_by_student_id: studentId,
      })
      .eq('id', inviteId)
      .is('redeemed_at', null)
      .select('id'),
  );
  return rows.length > 0;
}

export async function listOpenInvites(coachId: string, kind: InviteKind): Promise<InviteCode[]> {
  return unwrap<InviteCode[]>(
    await db
      .from('invite_codes')
      .select('*')
      .eq('coach_id', coachId)
      .eq('kind', kind)
      .is('redeemed_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false }),
  );
}

export async function getCoach(coachId: string): Promise<Coach> {
  const coach = unwrapMaybe<Coach>(
    await db.from('coaches').select('*').eq('id', coachId).maybeSingle(),
  );
  if (!coach) throw new DomainError('Coach não encontrado.');
  return coach;
}

/** Conecta o chat do coach ao perfil dele. Idempotente por (kind, external_id). */
export async function linkCoachChannel(
  coachId: string,
  kind: 'telegram' | 'whatsapp',
  externalId: string,
  displayName: string | undefined,
): Promise<void> {
  unwrap(
    await db
      .from('coach_channels')
      .upsert(
        {
          coach_id: coachId,
          kind,
          external_id: externalId,
          display_name: displayName ?? null,
          last_inbound_at: new Date().toISOString(),
        },
        { onConflict: 'kind,external_id' },
      )
      .select('id')
      .single(),
  );
}
