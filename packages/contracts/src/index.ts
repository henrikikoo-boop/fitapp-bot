import { z } from 'zod';

/** Public transport error shared by the API and all clients. */
export const apiErrorSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
  requestId: z.string().optional(),
  issues: z.array(z.unknown()).optional(),
});

export type ApiErrorResponse = z.infer<typeof apiErrorSchema>;

export const idSchema = z.string().uuid();
export type Id = z.infer<typeof idSchema>;

export const paginationQuerySchema = z.object({
  cursor: z.string().max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const pageInfoSchema = z.object({
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
});

export type PageInfo = z.infer<typeof pageInfoSchema>;

export function paginatedResponseSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return z.object({
    items: z.array(itemSchema),
    page: pageInfoSchema,
  });
}

export const idempotencyKeySchema = z.string().min(8).max(200);
export const operationIdSchema = idempotencyKeySchema;

/** Metadata echoed by mutation responses and used to correlate safe retries. */
export const idempotencyMetadataSchema = z.object({
  operationId: operationIdSchema,
});

export type IdempotencyMetadata = z.infer<typeof idempotencyMetadataSchema>;

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  features: z.record(z.boolean()),
  version: z.string(),
  releaseId: z.string().optional(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const readinessResponseSchema = z.object({
  status: z.enum(['ready', 'not_ready']),
  checks: z.object({ database: z.boolean() }),
  releaseId: z.string().optional(),
});
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;

/** Metadata used to correlate retries without leaking payloads into logs. */
export const operationMetadataSchema = z.object({
  requestId: z.string().min(1).max(200).optional(),
  operationId: z.string().min(1).max(200).optional(),
});

export type OperationMetadata = z.infer<typeof operationMetadataSchema>;

export const channelKindSchema = z.enum(['telegram', 'whatsapp']);
export type ChannelKind = z.infer<typeof channelKindSchema>;

// --- Versioned public API ---------------------------------------------------

/** Deliberately excludes auth_user_id, service-provider identifiers and secrets. */
export const publicCoachSchema = z.object({
  id: idSchema,
  full_name: z.string(),
  email: z.string().email(),
  phone: z.string().nullable(),
  professional_reg: z.string().nullable(),
  profession: z.string().nullable(),
  timezone: z.string(),
  locale: z.string(),
  seat_limit: z.number().int().nonnegative(),
  onboarded_at: z.string().nullable(),
});

export type PublicCoach = z.infer<typeof publicCoachSchema>;

export const profileResponseSchema = z.object({
  coach: publicCoachSchema,
});

export type ProfileResponse = z.infer<typeof profileResponseSchema>;

export const publicStudentSchema = z.object({
  id: idSchema,
  profile: z.enum(['basic', 'ai', 'coached']),
  status: z.enum(['pending_anamnesis', 'active', 'paused', 'churned']),
  full_name: z.string().nullable(),
  email: z.string().email().nullable(),
  birth_date: z.string().nullable(),
  sex: z.enum(['female', 'male', 'other']).nullable(),
  height_cm: z.number().nullable(),
  timezone: z.string(),
  locale: z.string(),
  terms_accepted_at: z.string().nullable(),
  health_disclaimer_ack_at: z.string().nullable(),
  last_seen_at: z.string().nullable(),
  created_at: z.string(),
  last_checkin_at: z.string().nullable(),
});

export type PublicStudent = z.infer<typeof publicStudentSchema>;

export const studentsListResponseSchema = z.object({
  students: z.array(publicStudentSchema),
  page: pageInfoSchema,
});

export type StudentsListResponse = z.infer<typeof studentsListResponseSchema>;

export const studentResponseSchema = z.object({
  student: publicStudentSchema,
});

export type StudentResponse = z.infer<typeof studentResponseSchema>;

const checkinFieldsSchema = z.object({
  id: idSchema,
  student_id: idSchema,
  kind: z.enum(['daily', 'weekly']),
  reference_date: z.string(),
  diet_adherence_pct: z.number().nullable(),
  workout_completed: z.boolean().nullable(),
  weight_kg: z.number().nullable(),
  sleep_hours: z.number().nullable(),
  water_liters: z.number().nullable(),
  energy_level: z.number().nullable(),
  mood: z.number().nullable(),
  notes: z.string().nullable(),
  created_at: z.string(),
});

export const measurementSchema = z.object({
  id: idSchema,
  student_id: idSchema,
  measured_at: z.string(),
  weight_kg: z.number().nullable(),
  body_fat_pct: z.number().nullable(),
  waist_cm: z.number().nullable(),
  hip_cm: z.number().nullable(),
  chest_cm: z.number().nullable(),
  arm_cm: z.number().nullable(),
  arm_left_relaxed_cm: z.number().nullable(),
  arm_right_relaxed_cm: z.number().nullable(),
  arm_left_contracted_cm: z.number().nullable(),
  arm_right_contracted_cm: z.number().nullable(),
  thigh_cm: z.number().nullable(),
  thigh_left_cm: z.number().nullable(),
  thigh_right_cm: z.number().nullable(),
  forearm_left_cm: z.number().nullable(),
  forearm_right_cm: z.number().nullable(),
  calf_cm: z.number().nullable(),
  calf_left_cm: z.number().nullable(),
  calf_right_cm: z.number().nullable(),
  neck_cm: z.number().nullable(),
  notes: z.string().nullable(),
});

export type Checkin = z.infer<typeof checkinFieldsSchema>;
export type Measurement = z.infer<typeof measurementSchema>;

export const trackingQuerySchema = paginationQuerySchema.extend({
  sinceDays: z.coerce.number().int().min(1).max(365).default(90),
});

export type TrackingQuery = z.infer<typeof trackingQuerySchema>;

export const trackingResponseSchema = z.object({
  checkins: z.array(checkinFieldsSchema),
  measurements: z.array(measurementSchema),
});

export type TrackingResponse = z.infer<typeof trackingResponseSchema>;

export const checkinRequestSchema = z.object({
  referenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'referenceDate deve usar YYYY-MM-DD'),
  kind: z.enum(['daily', 'weekly']).default('daily'),
  dietAdherencePct: z.number().min(0).max(100).nullable().optional(),
  workoutCompleted: z.boolean().nullable().optional(),
  weightKg: z.number().positive().max(500).nullable().optional(),
  sleepHours: z.number().min(0).max(24).nullable().optional(),
  waterLiters: z.number().min(0).max(100).nullable().optional(),
  energyLevel: z.number().int().min(1).max(5).nullable().optional(),
  mood: z.number().int().min(1).max(5).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
});

/** Input type preserves defaults as optional for callers; parsing supplies them. */
export type CheckinRequest = z.input<typeof checkinRequestSchema>;

export const checkinResponseSchema = z.object({
  checkin: checkinFieldsSchema,
  idempotency: idempotencyMetadataSchema,
});

export type CheckinResponse = z.infer<typeof checkinResponseSchema>;

// --- Sync transport ---------------------------------------------------------

export const syncCursorSchema = z.string().max(512);
export const syncEntitySchema = z.enum(['checkin', 'measurement', 'anamnesis']);
export const syncOperationSchema = z.object({
  operationId: operationIdSchema,
  entity: syncEntitySchema,
  action: z.enum(['upsert', 'delete']),
  payload: z.record(z.unknown()),
  baseVersion: z.number().int().nonnegative().nullable().optional(),
});

export const syncPushRequestSchema = z.object({
  deviceId: z.string().min(1).max(200),
  operations: z.array(syncOperationSchema).max(100),
});

export const syncChangeSchema = z.object({
  cursor: syncCursorSchema,
  entity: syncEntitySchema,
  entityId: idSchema,
  action: z.enum(['upsert', 'delete']),
  version: z.number().int().positive(),
  changedAt: z.string(),
  payload: z.record(z.unknown()).nullable(),
});

export const syncPullResponseSchema = z.object({
  changes: z.array(syncChangeSchema),
  nextCursor: syncCursorSchema.nullable(),
  hasMore: z.boolean(),
});

export const syncPullQuerySchema = z.object({
  cursor: syncCursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const syncOperationResultSchema = z.object({
  operationId: operationIdSchema,
  status: z.enum(['accepted', 'rejected', 'conflict']),
  error: apiErrorSchema.optional(),
});

export const syncPushResponseSchema = z.object({
  results: z.array(syncOperationResultSchema),
});

export type SyncPushRequest = z.infer<typeof syncPushRequestSchema>;
export type SyncPullResponse = z.infer<typeof syncPullResponseSchema>;
export type SyncPushResponse = z.infer<typeof syncPushResponseSchema>;
export type SyncPullQuery = z.infer<typeof syncPullQuerySchema>;
export type SyncOperationResult = z.infer<typeof syncOperationResultSchema>;

// --- Mobile identity, access and invite transport ----------------------------

/** App-level role. Supabase remains the identity provider; this is API scope. */
export const appRoleSchema = z.enum(['student', 'coach']);
export type AppRole = z.infer<typeof appRoleSchema>;

export const entitlementStatusSchema = z.enum([
  'pending', 'trialing', 'active', 'paused', 'past_due', 'canceled', 'expired',
]);
export type EntitlementStatus = z.infer<typeof entitlementStatusSchema>;

export const entitlementSourceSchema = z.enum(['purchase', 'trial', 'pro_invite', 'manual']);
export type EntitlementSource = z.infer<typeof entitlementSourceSchema>;

/** Safe, read-only access projection. It never contains Stripe identifiers. */
export const publicEntitlementSchema = z.object({
  id: idSchema,
  plan_code: z.string().min(1).max(100),
  audience: z.enum(['student', 'professional']),
  status: entitlementStatusSchema,
  source: entitlementSourceSchema,
  starts_at: z.string().datetime({ offset: true }),
  ends_at: z.string().datetime({ offset: true }).nullable(),
});

export type PublicEntitlement = z.infer<typeof publicEntitlementSchema>;

export const entitlementResponseSchema = z.object({
  entitlement: publicEntitlementSchema.nullable(),
});

export type EntitlementResponse = z.infer<typeof entitlementResponseSchema>;

export const inviteKindSchema = z.enum(['coach_link', 'student_invite']);
export type InviteKind = z.infer<typeof inviteKindSchema>;

export const publicInviteSchema = z.object({
  kind: inviteKindSchema,
  expires_at: z.string().datetime({ offset: true }),
});

export type PublicInvite = z.infer<typeof publicInviteSchema>;

export const invitePreviewResponseSchema = z.object({
  invite: publicInviteSchema,
});

export type InvitePreviewResponse = z.infer<typeof invitePreviewResponseSchema>;

// --- Ascenda student app -----------------------------------------------------

export const studentStatusSchema = z.enum(['pending_anamnesis', 'active', 'paused', 'churned']);
export type StudentStatus = z.infer<typeof studentStatusSchema>;

export const studentAppSchema = z.object({
  id: idSchema,
  status: studentStatusSchema,
  full_name: z.string().nullable(),
  email: z.string().email().nullable(),
  birth_date: z.string().nullable(),
  sex: z.enum(['female', 'male', 'other']).nullable(),
  height_cm: z.number().nullable(),
  timezone: z.string(),
  locale: z.string(),
  terms_accepted_at: z.string().nullable(),
  health_disclaimer_ack_at: z.string().nullable(),
  privacy_consent_at: z.string().nullable(),
  data_processing_consent_at: z.string().nullable(),
  communications_consent_at: z.string().nullable(),
});
export type StudentApp = z.infer<typeof studentAppSchema>;
export const studentAppResponseSchema = z.object({ student: studentAppSchema });
export type StudentAppResponse = z.infer<typeof studentAppResponseSchema>;

export const anamnesisAppSchema = z.object({
  id: idSchema,
  version: z.number().int().positive(),
  answers: z.record(z.unknown()),
  completed_at: z.string().nullable(),
});
export type AnamnesisApp = z.infer<typeof anamnesisAppSchema>;

export const onboardingResponseSchema = z.object({
  student: studentAppSchema,
  anamnesis: anamnesisAppSchema.nullable(),
  next_step_id: z.string().nullable(),
});
export type OnboardingResponse = z.infer<typeof onboardingResponseSchema>;
export const anamnesisSaveResponseSchema = z.object({
  student: studentAppSchema,
  anamnesis: anamnesisAppSchema,
  next_step_id: z.string().nullable(),
});
export type AnamnesisSaveResponse = z.infer<typeof anamnesisSaveResponseSchema>;

export const consentRequestSchema = z.object({
  terms: z.literal(true).optional(),
  health_disclaimer: z.literal(true).optional(),
  privacy: z.literal(true).optional(),
  data_processing: z.literal(true).optional(),
  communications: z.literal(true).optional(),
}).refine((value) => Object.values(value).some(Boolean), 'ao menos um consentimento deve ser aceito');
export type ConsentRequest = z.infer<typeof consentRequestSchema>;

export const anamnesisDraftRequestSchema = z.object({
  answers: z.record(z.unknown()).refine((answers) => Object.keys(answers).length <= 80),
  completed: z.boolean().default(false),
});
export type AnamnesisDraftRequest = z.input<typeof anamnesisDraftRequestSchema>;

// --- AI plan contracts (Sprints 10-11) --------------------------------------
// These schemas are deliberately shared by the server and clients. The model
// may suggest food/exercise text, but target calories/macros are supplied by
// the server and never trusted from this payload.
export const aiDietMealItemSchema = z.object({
  food: z.string().trim().min(1).max(200),
  qty: z.number().positive().max(10000),
  unit: z.string().trim().min(1).max(40),
  kcal: z.number().nonnegative().max(10000).optional(),
  p: z.number().nonnegative().max(1000).optional(),
  c: z.number().nonnegative().max(1000).optional(),
  f: z.number().nonnegative().max(1000).optional(),
});
export const aiDietMealSchema = z.object({
  name: z.string().trim().min(1).max(120),
  time: z.string().trim().max(20).optional(),
  /** Identificador estável da refeição (Etapa 8) — opcional na IA; o servidor preenche se faltar. */
  slot_key: z.string().trim().min(1).max(64).optional(),
  items: z.array(aiDietMealItemSchema).min(1).max(30),
  notes: z.string().max(2000).optional(),
});
export const aiDietOutputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  meals: z.array(aiDietMealSchema).min(3).max(8),
  notes: z.string().max(4000).optional(),
});
export type AiDietOutput = z.infer<typeof aiDietOutputSchema>;

export const aiWorkoutExerciseSchema = z.object({
  // Etapa 5 (PLANO_CATALOGO_EXERCICIOS.md, Fase 4): a IA escolhe pelo
  // exercise_id de um candidato do catálogo em vez de inventar `name` livre
  // — `name` continua vindo da IA como legenda de exibição imediata, mas o
  // sanitize (ai/schemas.ts) sobrescreve com o nome oficial do catálogo.
  exercise_id: z.string().uuid(),
  name: z.string().trim().min(1).max(200),
  sets: z.number().int().positive().max(20),
  reps: z.string().trim().min(1).max(40),
  rest_s: z.number().int().nonnegative().max(3600).optional(),
  notes: z.string().max(2000).optional(),
});
export const aiWorkoutSessionSchema = z.object({
  day: z.string().trim().min(1).max(80),
  focus: z.string().trim().min(1).max(160),
  exercises: z.array(aiWorkoutExerciseSchema).min(1).max(12),
});
export const aiWorkoutOutputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  sessions: z.array(aiWorkoutSessionSchema).min(1).max(7),
  notes: z.string().max(4000).optional(),
});
export type AiWorkoutOutput = z.infer<typeof aiWorkoutOutputSchema>;

/**
 * Importação de estratégia existente (cadia-refactor.md §6) — texto colado,
 * PDF ou imagem de um plano que o aluno já segue. Reaproveita
 * aiDietMealSchema para as refeições (mesmo formato de um plano gerado pela
 * IA), e acrescenta os campos que só fazem sentido num plano importado:
 * suplementação é registrada, nunca prescrita ou validada pela Cadia.
 */
export const aiStrategyImportSchema = z.object({
  title: z.string().trim().min(1).max(120).default('Plano importado'),
  meals: z.array(aiDietMealSchema).max(10).default([]),
  target_kcal: z.number().int().min(0).max(10000).nullable().default(null),
  target_protein_g: z.number().min(0).max(1000).nullable().default(null),
  target_carbs_g: z.number().min(0).max(2000).nullable().default(null),
  target_fat_g: z.number().min(0).max(1000).nullable().default(null),
  water_liters: z.number().min(0).max(20).nullable().default(null),
  supplements: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  professional_name: z.string().trim().min(1).max(200).nullable().default(null),
  valid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  notes: z.string().max(4000).optional(),
  extraction_confidence: z.enum(['low', 'medium', 'high']).default('medium'),
  extraction_notes: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
});
export type AiStrategyImport = z.infer<typeof aiStrategyImportSchema>;

/**
 * Avaliação corporal por foto (IA com visão). Por contrato, o modelo NUNCA
 * trata isso como medição clínica: o percentual é estimativa visual e pode ser
 * `null` quando as fotos não permitirem estimar com o mínimo de confiança.
 */
export const aiBodyAssessmentSchema = z.object({
  estimated_body_fat_pct: z.number().min(3).max(60).nullable(),
  confidence: z.enum(['low', 'medium', 'high']).default('low'),
  suspicious_photo: z.boolean().default(false),
  posture_notes: z.string().max(2000).optional(),
  distribution_notes: z.string().max(2000).optional(),
  red_flags: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
  summary: z.string().trim().min(1).max(4000),
});
export type AiBodyAssessment = z.infer<typeof aiBodyAssessmentSchema>;

/**
 * Análise de refeição por foto (IA com visão). Por contrato os valores são
 * FAIXAS — nunca precisão falsa: "Estimativa visual: 550–750 kcal". O modelo
 * lista alimentos e porções; o servidor é quem valida faixas e totais.
 */
export const aiMealPhotoSchema = z.object({
  detected_items: z.array(z.object({
    name: z.string().trim().min(1).max(200),
    estimated_portion: z.string().trim().min(1).max(200),
    confidence: z.enum(['low', 'medium', 'high']),
  })).min(1).max(20),
  estimated_calories_lo: z.number().int().min(0).max(5000),
  estimated_calories_hi: z.number().int().min(0).max(5000),
  estimated_protein_g_lo: z.number().min(0).max(500),
  estimated_protein_g_hi: z.number().min(0).max(500),
  estimated_carbs_g_lo: z.number().min(0).max(1000),
  estimated_carbs_g_hi: z.number().min(0).max(1000),
  estimated_fat_g_lo: z.number().min(0).max(500),
  estimated_fat_g_hi: z.number().min(0).max(500),
  // Estimativa pontual (não faixa): micronutrientes têm incerteza maior e
  // menor valor acionável imediato que macros — servem de sinal, não de meta.
  estimated_micronutrients: z.object({
    fiber_g: z.number().min(0).max(200).optional(),
    sodium_mg: z.number().min(0).max(20000).optional(),
    iron_mg: z.number().min(0).max(100).optional(),
    calcium_mg: z.number().min(0).max(5000).optional(),
    vitamin_c_mg: z.number().min(0).max(5000).optional(),
  }).default({}),
  uncertainty_reasons: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
  moderation_flags: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
  needs_clarification: z.boolean().default(false),
  summary: z.string().trim().min(1).max(4000),
});
export type AiMealPhoto = z.infer<typeof aiMealPhotoSchema>;

/**
 * Segunda opinião de IA sobre o plano ativo (dieta ou treino). A IA NUNCA
 * substitui o profissional: serve como camada extra de checagem, e qualquer
 * avaliação "preocupante" vai para revisão humana.
 */
export const aiSecondOpinionSchema = z.object({
  overall_assessment: z.enum(['on_track', 'needs_tweaks', 'concerning']),
  strengths: z.array(z.string().trim().min(1).max(400)).max(8).default([]),
  concerns: z.array(z.string().trim().min(1).max(400)).max(8).default([]),
  suggested_adjustments: z.array(z.string().trim().min(1).max(400)).max(8).default([]),
  summary: z.string().trim().min(1).max(4000),
});
export type AiSecondOpinion = z.infer<typeof aiSecondOpinionSchema>;

export const aiGenerationRequestSchema = z.object({
  kind: z.enum(['diet', 'workout']),
});
export type AiGenerationRequest = z.infer<typeof aiGenerationRequestSchema>;

export const aiReviewDiffSchema = z.object({
  changed: z.boolean(),
  changed_fields: z.array(z.string().max(120)).max(50),
  before_hash: z.string().regex(/^[a-f0-9]{64}$/),
  after_hash: z.string().regex(/^[a-f0-9]{64}$/),
  summary: z.string().max(1000),
});
export type AiReviewDiff = z.infer<typeof aiReviewDiffSchema>;

export const workoutExerciseSchema = z.object({
  index: z.number().int().nonnegative(),
  name: z.string().min(1).max(200),
  sets: z.number().int().positive().max(100),
  reps: z.string().min(1).max(40),
  rest_s: z.number().int().nonnegative().max(3600).nullable(),
  notes: z.string().max(2000).nullable(),
  // Etapa 5/7: presente quando o exercício veio do catálogo (planos gerados
  // pela IA depois da Fase 4) — templates/planos antigos continuam válidos
  // sem esses campos, por isso tudo aqui é opcional.
  exerciseId: idSchema.optional(),
  equipment: z.array(z.string()).optional(),
  instructions: z.string().optional(),
  videoUrl: z.string().optional(),
  videoAttribution: z.string().optional(),
});
export type WorkoutExercise = z.infer<typeof workoutExerciseSchema>;

export const todayPlanSchema = z.object({
  id: idSchema,
  title: z.string(),
  version: z.number().int().positive(),
});

export const todaySessionSchema = z.object({
  key: z.string().min(1),
  focus: z.string(),
  exercises: z.array(workoutExerciseSchema),
});

export const workoutSessionStateSchema = z.object({
  id: idSchema,
  session_key: z.string(),
  session_date: z.string(),
  status: z.enum(['in_progress', 'completed']),
  started_at: z.string(),
  completed_at: z.string().nullable(),
  sets: z.array(z.object({
    id: idSchema,
    exercise_index: z.number().int().nonnegative(),
    set_index: z.number().int().nonnegative(),
    weight_kg: z.number().nonnegative(),
    reps: z.number().int().nonnegative(),
    completed_at: z.string(),
  })),
});

export const todayResponseSchema = z.object({
  date: z.string(),
  student: studentAppSchema.pick({ id: true, full_name: true, status: true }),
  workout: z.object({
    plan: todayPlanSchema,
    session: todaySessionSchema,
    active_session: workoutSessionStateSchema.nullable(),
  }).nullable(),
});
export type TodayResponse = z.infer<typeof todayResponseSchema>;

export const workoutOperationRequestSchema = z.object({
  action: z.enum(['start', 'set', 'complete']),
  planId: idSchema.optional(),
  sessionId: idSchema.optional(),
  sessionKey: z.string().min(1).max(120).optional(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  exerciseIndex: z.number().int().nonnegative().max(100).optional(),
  setIndex: z.number().int().nonnegative().max(100).optional(),
  weightKg: z.number().min(0).max(1000).optional(),
  reps: z.number().int().min(0).max(1000).optional(),
}).superRefine((value, ctx) => {
  if (value.action === 'start' && (!value.planId || !value.sessionKey || !value.sessionDate)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'start requer plano, sessão e data' });
  }
  if (value.action === 'set' && (!value.sessionId || value.exerciseIndex === undefined || value.setIndex === undefined || value.weightKg === undefined || value.reps === undefined)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'set requer sessão, exercício, série, carga e repetições' });
  }
  if (value.action === 'complete' && !value.sessionId) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'complete requer sessão' });
});
export type WorkoutOperationRequest = z.input<typeof workoutOperationRequestSchema>;

export const workoutOperationResponseSchema = z.object({
  status: z.enum(['accepted', 'rejected', 'conflict']),
  operationId: operationIdSchema,
  session: workoutSessionStateSchema.optional(),
  set: z.object({
    id: idSchema,
    exercise_index: z.number().int().nonnegative(),
    set_index: z.number().int().nonnegative(),
    weight_kg: z.number().nonnegative(),
    reps: z.number().int().nonnegative(),
    completed_at: z.string(),
  }).optional(),
  error: apiErrorSchema.optional(),
});
export type WorkoutOperationResponse = z.infer<typeof workoutOperationResponseSchema>;

// --- Ascenda student Sprints 6-7 -------------------------------------------

export const studentPlanSchema = z.object({
  id: idSchema,
  version: z.number().int().positive(),
  title: z.string(),
  content: z.record(z.unknown()),
  target_kcal: z.number().nullable(),
  target_protein_g: z.number().nullable(),
  target_carbs_g: z.number().nullable(),
  target_fat_g: z.number().nullable(),
  published_at: z.string().nullable(),
});
export type StudentPlan = z.infer<typeof studentPlanSchema>;

export const nutritionAdherenceSchema = z.object({
  id: idSchema,
  reference_date: z.string(),
  followed_plan: z.boolean(),
  water_liters: z.number().nullable(),
});
export type NutritionAdherence = z.infer<typeof nutritionAdherenceSchema>;

export const nutritionEntrySchema = z.object({
  id: idSchema,
  reference_date: z.string(),
  meal_name: z.string(),
  description: z.string(),
  is_favorite: z.boolean(),
  repeated_from_date: z.string().nullable(),
  created_at: z.string(),
});
export type NutritionEntry = z.infer<typeof nutritionEntrySchema>;

export const studentNutritionResponseSchema = z.object({
  date: z.string(),
  plan: studentPlanSchema.nullable(),
  adherence: z.array(nutritionAdherenceSchema),
  today_entries: z.array(nutritionEntrySchema),
  favorites: z.array(nutritionEntrySchema),
});
export type StudentNutritionResponse = z.infer<typeof studentNutritionResponseSchema>;

export const nutritionActionRequestSchema = z.object({
  action: z.enum(['follow_plan', 'log_meal', 'repeat_yesterday', 'water']),
  referenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mealName: z.string().min(1).max(120).optional(),
  description: z.string().min(1).max(4000).optional(),
  isFavorite: z.boolean().optional(),
  waterLiters: z.number().min(0).max(15).optional(),
}).superRefine((value, ctx) => {
  if (value.action === 'log_meal' && (!value.mealName || !value.description)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'log_meal requer refeição e descrição' });
  }
  if (value.action === 'water' && value.waterLiters === undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'water requer litros' });
  }
});
export type NutritionActionRequest = z.input<typeof nutritionActionRequestSchema>;

export const measurementRequestSchema = z.object({
  measuredAt: z.string().datetime({ offset: true }).optional(),
  weightKg: z.number().positive().max(500).nullable().optional(),
  bodyFatPct: z.number().min(1).max(70).nullable().optional(),
  waistCm: z.number().positive().max(300).nullable().optional(),
  hipCm: z.number().positive().max(300).nullable().optional(),
  chestCm: z.number().positive().max(300).nullable().optional(),
  armCm: z.number().positive().max(150).nullable().optional(),
  armLeftRelaxedCm: z.number().positive().max(150).nullable().optional(),
  armRightRelaxedCm: z.number().positive().max(150).nullable().optional(),
  armLeftContractedCm: z.number().positive().max(150).nullable().optional(),
  armRightContractedCm: z.number().positive().max(150).nullable().optional(),
  thighCm: z.number().positive().max(200).nullable().optional(),
  thighLeftCm: z.number().positive().max(200).nullable().optional(),
  thighRightCm: z.number().positive().max(200).nullable().optional(),
  forearmLeftCm: z.number().positive().max(150).nullable().optional(),
  forearmRightCm: z.number().positive().max(150).nullable().optional(),
  calfCm: z.number().positive().max(150).nullable().optional(),
  calfLeftCm: z.number().positive().max(150).nullable().optional(),
  calfRightCm: z.number().positive().max(150).nullable().optional(),
  neckCm: z.number().positive().max(150).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
});
export type MeasurementRequest = z.input<typeof measurementRequestSchema>;

export const studentTrackingResponseSchema = z.object({
  checkins: z.array(checkinFieldsSchema),
  measurements: z.array(measurementSchema),
  summary: z.object({
    latest_weight_kg: z.number().nullable(),
    weight_delta_kg: z.number().nullable(),
    latest_measured_at: z.string().nullable(),
  }),
});
export type StudentTrackingResponse = z.infer<typeof studentTrackingResponseSchema>;

export const progressPhotoSchema = z.object({
  id: idSchema,
  captured_on: z.string(),
  created_at: z.string(),
  url: z.string().url().nullable(),
});
export type ProgressPhoto = z.infer<typeof progressPhotoSchema>;

export const progressPhotoUploadResponseSchema = z.object({
  photo: progressPhotoSchema,
  upload: z.object({ path: z.string(), token: z.string() }),
});
export type ProgressPhotoUploadResponse = z.infer<typeof progressPhotoUploadResponseSchema>;

export const privacyConsentValuesSchema = z.object({
  privacy: z.boolean(),
  data_processing: z.boolean(),
  communications: z.boolean(),
  progress_photos: z.boolean(),
  professional_sharing: z.boolean(),
});
export type PrivacyConsentValues = z.infer<typeof privacyConsentValuesSchema>;

export const privacyResponseSchema = z.object({
  consents: privacyConsentValuesSchema,
  professional_sharing_active: z.boolean(),
  export_requests: z.array(z.object({ id: idSchema, status: z.string(), created_at: z.string() })),
});
export type PrivacyResponse = z.infer<typeof privacyResponseSchema>;

export const privacyConsentRequestSchema = privacyConsentValuesSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  'ao menos um consentimento deve ser informado',
);
export type PrivacyConsentRequest = z.infer<typeof privacyConsentRequestSchema>;

export const dataExportResponseSchema = z.object({
  id: idSchema,
  status: z.enum(['requested', 'processing', 'ready', 'failed']),
  requested_at: z.string(),
});
export type DataExportResponse = z.infer<typeof dataExportResponseSchema>;

export const accountDeletionResponseSchema = z.object({
  status: z.literal('accepted'),
  operationId: operationIdSchema,
});
export type AccountDeletionResponse = z.infer<typeof accountDeletionResponseSchema>;

export const inviteRedeemResponseSchema = z.object({
  status: z.literal('accepted'),
  operationId: operationIdSchema,
  studentId: idSchema,
  coachId: idSchema,
});
export type InviteRedeemResponse = z.infer<typeof inviteRedeemResponseSchema>;

// --- Ascenda Coach Sprints 8-9 ----------------------------------------------

export const coachRiskLevelSchema = z.enum(['risk', 'warning', 'on_track', 'onboarding']);
export type CoachRiskLevel = z.infer<typeof coachRiskLevelSchema>;

export const coachStudentSummarySchema = z.object({
  id: idSchema,
  full_name: z.string().nullable(),
  status: studentStatusSchema,
  risk: coachRiskLevelSchema,
  risk_reason: z.string().nullable(),
  adherence_pct: z.number().min(0).max(100).nullable(),
  last_checkin_at: z.string().nullable(),
  active_plan_status: z.enum(['draft', 'pending_review', 'active', 'archived']).nullable(),
  consent: z.literal('active'),
});
export type CoachStudentSummary = z.infer<typeof coachStudentSummarySchema>;

export const coachQueueItemSchema = z.object({
  id: z.string().min(1).max(200),
  kind: z.enum(['message', 'review', 'risk']),
  student_id: idSchema.nullable(),
  student_name: z.string().nullable(),
  title: z.string().min(1).max(200),
  preview: z.string().max(400).nullable(),
  created_at: z.string(),
  action: z.enum(['respond', 'view', 'review', 'profile']),
  conversation_id: z.string().max(200).nullable(),
  plan_id: idSchema.nullable(),
});
export type CoachQueueItem = z.infer<typeof coachQueueItemSchema>;

export const coachSummaryResponseSchema = z.object({
  coach: publicCoachSchema,
  counters: z.object({
    active_students: z.number().int().nonnegative(),
    at_risk: z.number().int().nonnegative(),
    pending_reviews: z.number().int().nonnegative(),
    unread_messages: z.number().int().nonnegative(),
  }),
  queue: z.array(coachQueueItemSchema).max(30),
  policy: z.object({ role: z.literal('professional'), entitlement: z.literal('active') }),
  updated_at: z.string(),
});
export type CoachSummaryResponse = z.infer<typeof coachSummaryResponseSchema>;

export const coachStudentsQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(120).optional(),
  risk: coachRiskLevelSchema.optional(),
});
export type CoachStudentsQuery = z.input<typeof coachStudentsQuerySchema>;

export const coachStudentsResponseSchema = z.object({
  students: z.array(coachStudentSummarySchema),
  page: pageInfoSchema,
});
export type CoachStudentsResponse = z.infer<typeof coachStudentsResponseSchema>;

export const coachConversationMessageSchema = z.object({
  id: idSchema,
  direction: z.enum(['in', 'out']),
  body: z.string().nullable(),
  created_at: z.string(),
  channel: channelKindSchema,
});

export const coachConversationSchema = z.object({
  conversation_id: z.string().min(1).max(200),
  student: coachStudentSummarySchema,
  channel: channelKindSchema,
  unread_count: z.number().int().nonnegative(),
  last_message: coachConversationMessageSchema.nullable(),
  messages: z.array(coachConversationMessageSchema).max(100),
});
export type CoachConversation = z.infer<typeof coachConversationSchema>;

export const coachInboxResponseSchema = z.object({
  conversations: z.array(coachConversationSchema),
  page: pageInfoSchema,
});
export type CoachInboxResponse = z.infer<typeof coachInboxResponseSchema>;

export const coachReplyRequestSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});
export type CoachReplyRequest = z.infer<typeof coachReplyRequestSchema>;

export const coachReviewSchema = z.object({
  plan_id: idSchema,
  student_id: idSchema,
  student_name: z.string().nullable(),
  kind: z.enum(['diet', 'workout']),
  title: z.string(),
  status: z.literal('pending_review'),
  created_at: z.string(),
  guardrail_flags: z.array(z.string()),
  review_diff: aiReviewDiffSchema.nullable().optional(),
});
export const coachReviewsResponseSchema = z.object({ reviews: z.array(coachReviewSchema) });
export type CoachReviewsResponse = z.infer<typeof coachReviewsResponseSchema>;

export const coachReviewStatusRequestSchema = z.object({
  status: z.enum(['approved', 'rejected']),
});
export type CoachReviewStatusRequest = z.infer<typeof coachReviewStatusRequestSchema>;

export const coachNotificationPreferencesSchema = z.object({
  enabled: z.boolean(),
  push_messages: z.boolean(),
  push_urgent: z.boolean(),
  push_ai_badge: z.boolean(),
  push_risk_digest: z.boolean(),
  push_agenda: z.boolean(),
  push_daily_summary: z.boolean(),
  business_hours_start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  business_hours_end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  timezone: z.string().min(1).max(80),
  class_mode_until: z.string().datetime({ offset: true }).nullable(),
  grouping_window_minutes: z.number().int().min(5).max(120),
  content_policy: z.literal('no_clinical_content_in_push'),
});
export type CoachNotificationPreferences = z.infer<typeof coachNotificationPreferencesSchema>;

export const coachNotificationPreferencesPatchSchema = coachNotificationPreferencesSchema
  .omit({ content_policy: true })
  .partial();
export type CoachNotificationPreferencesPatch = z.infer<typeof coachNotificationPreferencesPatchSchema>;

// --- Catálogo de exercícios (Etapa 5, PLANO_CATALOGO_EXERCICIOS.md) --------

export const exerciseMovementPatternSchema = z.enum([
  'squat', 'hinge', 'horizontal_push', 'vertical_push', 'horizontal_pull',
  'vertical_pull', 'lunge', 'carry', 'core', 'isolation', 'cardio', 'mobility',
]);
export type ExerciseMovementPattern = z.infer<typeof exerciseMovementPatternSchema>;

export const exerciseDifficultySchema = z.enum(['beginner', 'intermediate', 'advanced']);
export type ExerciseDifficulty = z.infer<typeof exerciseDifficultySchema>;

export const exerciseSchema = z.object({
  id: idSchema,
  sourceCode: z.string(),
  externalCode: z.string(),
  name: z.string(),
  aliases: z.array(z.string()),
  movementPattern: exerciseMovementPatternSchema,
  primaryMuscle: z.string().nullable(),
  secondaryMuscles: z.array(z.string()),
  equipment: z.array(z.string()),
  difficulty: exerciseDifficultySchema,
  unilateral: z.boolean(),
  compound: z.boolean(),
  contraindicationTags: z.array(z.string()),
  techniqueRequirements: z.array(z.string()),
  instructions: z.string(),
  alternatives: z.array(z.string()),
  imageUrl: z.string().nullable(),
  videoUrl: z.string().nullable(),
});
export type ExerciseContract = z.infer<typeof exerciseSchema>;

export const exerciseMuscleGroupSchema = z.object({
  code: z.string(),
  name: z.string(),
  region: z.string(),
});
export type ExerciseMuscleGroup = z.infer<typeof exerciseMuscleGroupSchema>;

export const exerciseSourceSchema = z.object({
  code: z.string(),
  name: z.string(),
  license: z.string(),
  url: z.string().nullable(),
  version: z.string().nullable(),
});
export type ExerciseSource = z.infer<typeof exerciseSourceSchema>;

export const exerciseSearchParamsSchema = z.object({
  q: z.string().trim().min(1).max(120).optional(),
  muscle: z.string().trim().min(1).max(40).optional(),
  equipment: z.string().trim().min(1).max(40).optional(),
});
export type ExerciseSearchParams = z.infer<typeof exerciseSearchParamsSchema>;

export const exerciseListResponseSchema = z.object({
  exercises: z.array(exerciseSchema),
});
export type ExerciseListResponse = z.infer<typeof exerciseListResponseSchema>;
