import {
  type Anamnesis, type ChannelKind, type Student,
  type StudentChannel, type StudentProfile,
} from '../lib/db.js';
import { eq, sql } from 'drizzle-orm';
import { getDrizzleConnection } from '../db/drizzle/client.js';
import { students } from '../db/drizzle/schema.js';

/** Aluno + canal por onde ele chegou. É o contexto de toda mensagem do bot. */
export interface StudentContext {
  student: Student;
  channel: StudentChannel;
}

export async function findStudentByChannel(
  kind: ChannelKind,
  externalId: string,
): Promise<StudentContext | null> {
  const { db: drizzleDb } = getDrizzleConnection();
  const rows = (await drizzleDb.execute(sql`
    select sc.id as channel_id, sc.student_id, sc.kind, sc.external_id,
           sc.display_name, sc.last_inbound_at, sc.blocked_at,
           s.id, s.profile, s.status, s.full_name, s.email,
           s.birth_date, s.sex, s.height_cm, s.timezone, s.locale,
           s.terms_accepted_at, s.health_disclaimer_ack_at,
           s.privacy_consent_at, s.data_processing_consent_at,
           s.communications_consent_at, s.last_seen_at, s.created_at,
           s.updated_at, s.checkin_cadence, s.reminder_hour, s.communication_tone,
           s.wants_weight_reminder, s.wants_weekly_summary, s.wants_meal_reminder, s.first_commitment,
           s.first_weekly_summary_at, s.consecutive_missed_checkins
    from student_channels sc
    join students s on s.id = sc.student_id
    where sc.kind = ${kind} and sc.external_id = ${externalId}
    limit 1
  `)).rows as unknown as Array<Record<string, unknown>>;
  const row = rows[0];
  if (!row) return null;
  const student = drizzleStudent(row);
  const channel: StudentChannel = {
    id: String(row.channel_id), student_id: String(row.student_id), kind: row.kind as ChannelKind,
    external_id: String(row.external_id), display_name: (row.display_name as string | null) ?? null,
    last_inbound_at: (row.last_inbound_at as string | null) ?? null,
    blocked_at: (row.blocked_at as string | null) ?? null,
  };
  return { student, channel };
}

/**
 * Cria aluno avulso na primeira mensagem.
 *
 * Começa sempre em 'basic': o perfil com IA só é liberado por assinatura ativa,
 * o que evita que alguém entre no bot e caia direto no fluxo de IA sem passar
 * pelas travas.
 */
export async function createSelfServeStudent(
  kind: ChannelKind,
  externalId: string,
  displayName: string | undefined,
): Promise<StudentContext> {
  const { db: drizzleDb } = getDrizzleConnection();

  const studentRows = (await drizzleDb.execute(sql`
    insert into students (profile, status, full_name)
    values (${'basic' satisfies StudentProfile}, 'pending_anamnesis', ${displayName ?? null})
    returning id, profile, status, full_name, email, birth_date, sex, height_cm,
      timezone, locale, terms_accepted_at, health_disclaimer_ack_at, privacy_consent_at,
      data_processing_consent_at, communications_consent_at, last_seen_at, created_at,
      checkin_cadence, reminder_hour, communication_tone, wants_weight_reminder,
      wants_weekly_summary, first_commitment, first_weekly_summary_at, consecutive_missed_checkins
  `)).rows as unknown as Array<Record<string, unknown>>;
  const student = drizzleStudent(studentRows[0]!);

  const channelRows = (await drizzleDb.execute(sql`
    insert into student_channels (student_id, kind, external_id, display_name, last_inbound_at)
    values (${student.id}, ${kind}, ${externalId}, ${displayName ?? null}, ${new Date().toISOString()})
    returning id, student_id, kind, external_id, display_name, last_inbound_at, blocked_at
  `)).rows as unknown as Array<Record<string, unknown>>;
  const channelRow = channelRows[0]!;
  const channel: StudentChannel = {
    id: String(channelRow.id), student_id: String(channelRow.student_id), kind: channelRow.kind as ChannelKind,
    external_id: String(channelRow.external_id), display_name: (channelRow.display_name as string | null) ?? null,
    last_inbound_at: (channelRow.last_inbound_at as string | null) ?? null,
    blocked_at: (channelRow.blocked_at as string | null) ?? null,
  };

  return { student, channel };
}

export async function touchChannel(channelId: string): Promise<void> {
  const now = new Date().toISOString();
  await getDrizzleConnection().db.execute(sql`update student_channels set last_inbound_at = ${now} where id = ${channelId}`);
}

export async function touchStudentSeen(studentId: string): Promise<void> {
  await getDrizzleConnection().db.execute(sql`update students set last_seen_at = ${new Date().toISOString()} where id = ${studentId}`);
}

function drizzleStudent(row: Record<string, unknown>): Student {
  return {
    id: String(row.id), auth_user_id: (row.auth_user_id as string | null) ?? null,
    profile: row.profile as StudentProfile,
    status: row.status as Student['status'], full_name: (row.full_name as string | null) ?? null,
    email: (row.email as string | null) ?? null, birth_date: (row.birth_date as string | null) ?? null,
    sex: (row.sex as Student['sex']) ?? null, height_cm: row.height_cm === null ? null : Number(row.height_cm),
    timezone: String(row.timezone), locale: String(row.locale),
    terms_accepted_at: (row.terms_accepted_at as string | null) ?? null,
    health_disclaimer_ack_at: (row.health_disclaimer_ack_at as string | null) ?? null,
    privacy_consent_at: (row.privacy_consent_at as string | null) ?? null,
    data_processing_consent_at: (row.data_processing_consent_at as string | null) ?? null,
    communications_consent_at: (row.communications_consent_at as string | null) ?? null,
    last_seen_at: (row.last_seen_at as string | null) ?? null,
    checkin_cadence: (row.checkin_cadence as Student['checkin_cadence']) ?? 'daily',
    reminder_hour: row.reminder_hour === null || row.reminder_hour === undefined ? 19 : Number(row.reminder_hour),
    communication_tone: (row.communication_tone as Student['communication_tone']) ?? 'friendly',
    wants_weight_reminder: (row.wants_weight_reminder as boolean | null) ?? true,
    wants_weekly_summary: (row.wants_weekly_summary as boolean | null) ?? true,
    wants_meal_reminder: (row.wants_meal_reminder as boolean | null) ?? false,
    first_commitment: (row.first_commitment as string | null) ?? null,
    first_weekly_summary_at: (row.first_weekly_summary_at as string | null) ?? null,
    consecutive_missed_checkins: row.consecutive_missed_checkins === null || row.consecutive_missed_checkins === undefined ? 0 : Number(row.consecutive_missed_checkins),
    created_at: String(row.created_at),
  };
}

/**
 * "Aceito, vamos lá" é um único aceite que cobre termos, aviso de saúde e
 * tratamento de dados — o texto de `welcome()` já é explícito sobre os três.
 * `data_processing_consent_at` também é lido por `evaluateAiEligibility`
 * (domain/guardrails.ts); não gravar aqui bloqueava toda geração de IA para
 * quem nunca passou pelo app mobile (hoje, 100% do bot).
 */
export async function acceptTerms(studentId: string): Promise<void> {
  const now = new Date().toISOString();
  await getDrizzleConnection().db.execute(
    sql`update students set terms_accepted_at = ${now}, health_disclaimer_ack_at = ${now}, privacy_consent_at = ${now}, data_processing_consent_at = ${now} where id = ${studentId}`,
  );
}

export async function updateStudent(
  studentId: string,
  patch: Partial<Pick<Student,
    | 'full_name' | 'birth_date' | 'sex' | 'height_cm' | 'status' | 'email'
    | 'checkin_cadence' | 'reminder_hour' | 'communication_tone'
    | 'wants_weight_reminder' | 'wants_weekly_summary' | 'wants_meal_reminder' | 'first_commitment' | 'first_weekly_summary_at'
    | 'consecutive_missed_checkins'
  >>,
): Promise<Student> {
  const { db: drizzleDb } = getDrizzleConnection();
  const set: Record<string, unknown> = {};
  if ('full_name' in patch) set.fullName = patch.full_name;
  if ('birth_date' in patch) set.birthDate = patch.birth_date;
  if ('sex' in patch) set.sex = patch.sex;
  if ('height_cm' in patch) set.heightCm = patch.height_cm === null ? null : String(patch.height_cm);
  if ('status' in patch) set.status = patch.status;
  if ('email' in patch) set.email = patch.email;
  if ('checkin_cadence' in patch) set.checkinCadence = patch.checkin_cadence;
  if ('reminder_hour' in patch) set.reminderHour = patch.reminder_hour;
  if ('communication_tone' in patch) set.communicationTone = patch.communication_tone;
  if ('wants_weight_reminder' in patch) set.wantsWeightReminder = patch.wants_weight_reminder;
  if ('wants_weekly_summary' in patch) set.wantsWeeklySummary = patch.wants_weekly_summary;
  if ('wants_meal_reminder' in patch) set.wantsMealReminder = patch.wants_meal_reminder;
  if ('first_commitment' in patch) set.firstCommitment = patch.first_commitment;
  if ('first_weekly_summary_at' in patch) set.firstWeeklySummaryAt = patch.first_weekly_summary_at;
  if ('consecutive_missed_checkins' in patch) set.consecutiveMissedCheckins = patch.consecutive_missed_checkins;

  const [row] = await drizzleDb.update(students).set(set).where(eq(students.id, studentId)).returning();
  if (!row) throw new Error('db: aluno não encontrado ao atualizar');
  return drizzleStudent(row as unknown as Record<string, unknown>);
}

/** Anamnese vigente (maior versão). */
export async function getLatestAnamnesis(studentId: string): Promise<Anamnesis | null> {
  const rows = (await getDrizzleConnection().db.execute(sql`
    select * from anamneses where student_id = ${studentId} order by version desc limit 1
  `)).rows as unknown as Anamnesis[];
  return rows[0] ?? null;
}
