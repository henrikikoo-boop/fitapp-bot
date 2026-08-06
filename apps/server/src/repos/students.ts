import {
  db, unwrap, unwrapMaybe,
  type Anamnesis, type ChannelKind, type Coach, type Student,
  type StudentChannel, type StudentProfile,
} from '../lib/db.js';

/** Aluno + canal por onde ele chegou. É o contexto de toda mensagem do bot. */
export interface StudentContext {
  student: Student;
  channel: StudentChannel;
  coach: Coach | null;
}

const STUDENT_COLS =
  'id, coach_id, profile, status, full_name, email, birth_date, sex, height_cm, ' +
  'timezone, locale, terms_accepted_at, health_disclaimer_ack_at, privacy_consent_at, ' +
  'data_processing_consent_at, communications_consent_at, last_seen_at, created_at';

export async function findStudentByChannel(
  kind: ChannelKind,
  externalId: string,
): Promise<StudentContext | null> {
  const channel = unwrapMaybe<StudentChannel>(
    await db
      .from('student_channels')
      .select('id, student_id, kind, external_id, display_name, last_inbound_at, blocked_at')
      .eq('kind', kind)
      .eq('external_id', externalId)
      .maybeSingle(),
  );
  if (!channel) return null;

  const student = unwrap<Student>(
    await db.from('students').select(STUDENT_COLS).eq('id', channel.student_id).single(),
  );

  const coach = student.coach_id
    ? unwrapMaybe<Coach>(
        await db.from('coaches').select('*').eq('id', student.coach_id).maybeSingle(),
      )
    : null;

  return { student, channel, coach };
}

/**
 * Cria aluno avulso na primeira mensagem.
 *
 * Começa sempre em 'basic': o perfil com IA só é liberado por assinatura ativa,
 * e o perfil 'coached' só existe via convite de um coach. Isso evita que
 * alguém entre no bot e caia direto no fluxo de IA sem passar pelas travas.
 */
export async function createSelfServeStudent(
  kind: ChannelKind,
  externalId: string,
  displayName: string | undefined,
): Promise<StudentContext> {
  const student = unwrap<Student>(
    await db
      .from('students')
      .insert({
        profile: 'basic' satisfies StudentProfile,
        status: 'pending_anamnesis',
        full_name: displayName ?? null,
      })
      .select(STUDENT_COLS)
      .single(),
  );

  const channel = unwrap<StudentChannel>(
    await db
      .from('student_channels')
      .insert({
        student_id: student.id,
        kind,
        external_id: externalId,
        display_name: displayName ?? null,
        last_inbound_at: new Date().toISOString(),
      })
      .select('id, student_id, kind, external_id, display_name, last_inbound_at, blocked_at')
      .single(),
  );

  return { student, channel, coach: null };
}

export async function touchChannel(channelId: string): Promise<void> {
  const now = new Date().toISOString();
  await db.from('student_channels').update({ last_inbound_at: now }).eq('id', channelId);
}

export async function touchStudentSeen(studentId: string): Promise<void> {
  await db.from('students').update({ last_seen_at: new Date().toISOString() }).eq('id', studentId);
}

export async function acceptTerms(studentId: string): Promise<void> {
  const now = new Date().toISOString();
  unwrap(
    await db
      .from('students')
      .update({ terms_accepted_at: now, health_disclaimer_ack_at: now })
      .eq('id', studentId)
      .select('id')
      .single(),
  );
}

export async function updateStudent(
  studentId: string,
  patch: Partial<Pick<Student, 'full_name' | 'birth_date' | 'sex' | 'height_cm' | 'status' | 'email'>>,
): Promise<Student> {
  return unwrap<Student>(
    await db.from('students').update(patch).eq('id', studentId).select(STUDENT_COLS).single(),
  );
}

/** Anamnese vigente (maior versão). */
export async function getLatestAnamnesis(studentId: string): Promise<Anamnesis | null> {
  return unwrapMaybe<Anamnesis>(
    await db
      .from('anamneses')
      .select('*')
      .eq('student_id', studentId)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
}

export async function listStudentsOfCoach(coachId: string): Promise<Student[]> {
  return unwrap<Student[]>(
    await db
      .from('students')
      .select(STUDENT_COLS)
      .eq('coach_id', coachId)
      .order('created_at', { ascending: false }),
  );
}

/**
 * Vincula um aluno a um coach, promovendo-o a 'coached'.
 *
 * A partir daqui o bot passa a negar criação e edição de plano para esse aluno:
 * quem prescreve é o profissional. Respeita o limite de vagas do coach.
 */
export async function attachStudentToCoach(studentId: string, coachId: string): Promise<Student> {
  const coach = unwrap<Coach>(
    await db.from('coaches').select('*').eq('id', coachId).single(),
  );
  const { count } = await db
    .from('students')
    .select('id', { count: 'exact', head: true })
    .eq('coach_id', coachId)
    .in('status', ['active', 'pending_anamnesis']);

  if ((count ?? 0) >= coach.seat_limit) {
    throw new Error(`Limite de ${coach.seat_limit} alunos ativos atingido para este coach.`);
  }

  return unwrap<Student>(
    await db
      .from('students')
      .update({ coach_id: coachId, profile: 'coached', invited_by_coach_at: new Date().toISOString() })
      .eq('id', studentId)
      .select(STUDENT_COLS)
      .single(),
  );
}

export async function findCoachByChannel(
  kind: ChannelKind,
  externalId: string,
): Promise<Coach | null> {
  const row = unwrapMaybe<{ coach_id: string }>(
    await db
      .from('coach_channels')
      .select('coach_id')
      .eq('kind', kind)
      .eq('external_id', externalId)
      .maybeSingle(),
  );
  if (!row) return null;
  return unwrapMaybe<Coach>(
    await db.from('coaches').select('*').eq('id', row.coach_id).maybeSingle(),
  );
}
