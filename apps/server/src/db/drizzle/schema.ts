import { boolean, date, integer, jsonb, numeric, pgEnum, pgTable, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Typed read foundation for the existing `students` table.
 *
 * This is intentionally additive: Supabase remains the active runtime client
 * and db/migrations/*.sql remains the authoritative schema history.
 */
export const studentProfile = pgEnum('student_profile', ['basic', 'ai']);
export const studentStatus = pgEnum('student_status', ['pending_anamnesis', 'active', 'paused', 'churned']);
export const biologicalSex = pgEnum('biological_sex', ['female', 'male', 'other']);

export const students = pgTable('students', {
  id: uuid('id').defaultRandom().primaryKey(),
  authUserId: uuid('auth_user_id'),
  profile: studentProfile('profile').notNull(),
  status: studentStatus('status').notNull().default('pending_anamnesis'),
  fullName: text('full_name'),
  email: text('email'),
  birthDate: date('birth_date', { mode: 'string' }),
  sex: biologicalSex('sex'),
  heightCm: numeric('height_cm', { precision: 5, scale: 1 }),
  timezone: text('timezone').notNull().default('America/Sao_Paulo'),
  locale: text('locale').notNull().default('pt-BR'),
  termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true, mode: 'string' }),
  healthDisclaimerAckAt: timestamp('health_disclaimer_ack_at', { withTimezone: true, mode: 'string' }),
  privacyConsentAt: timestamp('privacy_consent_at', { withTimezone: true, mode: 'string' }),
  dataProcessingConsentAt: timestamp('data_processing_consent_at', { withTimezone: true, mode: 'string' }),
  communicationsConsentAt: timestamp('communications_consent_at', { withTimezone: true, mode: 'string' }),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'string' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
  checkinCadence: text('checkin_cadence').notNull().default('daily'),
  reminderHour: smallint('reminder_hour').notNull().default(19),
  communicationTone: text('communication_tone').notNull().default('friendly'),
  wantsWeightReminder: boolean('wants_weight_reminder').notNull().default(true),
  wantsWeeklySummary: boolean('wants_weekly_summary').notNull().default(true),
  wantsMealReminder: boolean('wants_meal_reminder').notNull().default(false),
  firstCommitment: text('first_commitment'),
  firstWeeklySummaryAt: date('first_weekly_summary_at', { mode: 'string' }),
  consecutiveMissedCheckins: integer('consecutive_missed_checkins').notNull().default(0),
});

export type StudentRow = typeof students.$inferSelect;
export type NewStudentRow = typeof students.$inferInsert;

export const studentOperationRecords = pgTable('student_operation_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  authUserId: uuid('auth_user_id').notNull(),
  operationId: text('operation_id').notNull(),
  operationKind: text('operation_kind').notNull(),
  requestHash: text('request_hash').notNull(),
  status: text('status').notNull(),
  responseBody: jsonb('response_body'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true, mode: 'string' }),
});

export const workoutSessions = pgTable('workout_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  studentId: uuid('student_id').notNull(),
  planId: uuid('plan_id').notNull(),
  sessionKey: text('session_key').notNull(),
  sessionDate: date('session_date', { mode: 'string' }).notNull(),
  status: text('status').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true, mode: 'string' }),
});

export const workoutSets = pgTable('workout_sets', {
  id: uuid('id').defaultRandom().primaryKey(),
  sessionId: uuid('session_id').notNull(),
  exerciseIndex: integer('exercise_index').notNull(),
  setIndex: integer('set_index').notNull(),
  weightKg: numeric('weight_kg', { precision: 6, scale: 2 }).notNull(),
  reps: integer('reps').notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
  operationId: text('operation_id').notNull(),
});
