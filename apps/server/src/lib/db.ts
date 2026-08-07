import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { config } from '../config.js';
import type { AdherenceBarrier } from '../repos/adherence.js';

export type StudentProfile = 'basic' | 'ai';
export type StudentStatus = 'pending_anamnesis' | 'active' | 'paused' | 'churned';
export type ChannelKind = 'telegram' | 'whatsapp';
export type PlanKind = 'diet' | 'workout';
export type PlanStatus = 'draft' | 'pending_review' | 'active' | 'archived';
export type AuthorKind = 'coach' | 'ai' | 'student' | 'system';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'high' | 'athlete';
export type GoalKind = 'fat_loss' | 'muscle_gain' | 'maintenance' | 'health' | 'performance';
export type BiologicalSex = 'female' | 'male' | 'other';
export type SubscriptionStatus =
  | 'trialing' | 'active' | 'past_due' | 'canceled' | 'incomplete' | 'unpaid';

export interface Coach {
  id: string;
  auth_user_id: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  professional_reg: string | null;
  profession: string | null;
  timezone: string;
  locale: string;
  seat_limit: number;
  stripe_customer_id: string | null;
  onboarded_at: string | null;
}

export interface Student {
  id: string;
  auth_user_id?: string | null;
  profile: StudentProfile;
  status: StudentStatus;
  full_name: string | null;
  email: string | null;
  birth_date: string | null;
  sex: BiologicalSex | null;
  height_cm: number | null;
  timezone: string;
  locale: string;
  terms_accepted_at: string | null;
  health_disclaimer_ack_at: string | null;
  privacy_consent_at?: string | null;
  data_processing_consent_at?: string | null;
  communications_consent_at?: string | null;
  last_seen_at: string | null;
  created_at: string;
  /** Bloco 5 do onboarding (cadia-refactor.md §4) — preferências vivas, fora do fluxo de anamnese. */
  checkin_cadence: CheckinCadence;
  reminder_hour: number;
  communication_tone: CommunicationTone;
  wants_weight_reminder: boolean;
  wants_weekly_summary: boolean;
  /** Lembrete de refeição por horário do plano — opt-in (Etapa 8). */
  wants_meal_reminder: boolean;
  first_commitment: string | null;
  first_weekly_summary_at: string | null;
  /** Lembretes adaptativos (cadia-refactor.md §13) — zera a cada check-in. */
  consecutive_missed_checkins: number;
}

export type CheckinCadence = 'daily' | 'weekdays' | 'few_times_week';
export type CommunicationTone = 'direct' | 'friendly' | 'motivational';
export type ExistingPlanSource = 'self' | 'professional' | 'app' | 'other';
export type DietAttemptDuration = 'never' | 'less_than_month' | 'one_to_three_months' | 'three_to_six_months' | 'more_than_six_months';

export interface StudentChannel {
  id: string;
  student_id: string;
  kind: ChannelKind;
  external_id: string;
  display_name: string | null;
  last_inbound_at: string | null;
  blocked_at: string | null;
}

export interface Anamnesis {
  id: string;
  student_id: string;
  version: number;
  answers: Record<string, unknown>;
  weight_kg: number | null;
  activity_level: ActivityLevel | null;
  goal: GoalKind | null;
  training_days_per_week: number | null;
  has_chronic_condition: boolean;
  chronic_conditions: string[];
  takes_medication: boolean;
  medications: string[];
  food_allergies: string[];
  dietary_restrictions: string[];
  injuries: string[];
  is_pregnant_or_breastfeeding: boolean;
  has_eating_disorder_history: boolean;
  completed_at: string | null;
  /** Blocos 2-4 do onboarding (cadia-refactor.md §4) — pontuais, versionados com a anamnese. */
  success_definition: string | null;
  has_existing_plan: boolean | null;
  existing_plan_source: ExistingPlanSource | null;
  diet_attempt_duration: DietAttemptDuration | null;
  meal_prep_minutes: number | null;
  primary_barrier: AdherenceBarrier | null;
}

export interface Measurement {
  id: string;
  student_id: string;
  measured_at: string;
  weight_kg: number | null;
  body_fat_pct: number | null;
  waist_cm: number | null;
  hip_cm: number | null;
  chest_cm: number | null;
  arm_cm: number | null;
  arm_left_relaxed_cm: number | null;
  arm_right_relaxed_cm: number | null;
  arm_left_contracted_cm: number | null;
  arm_right_contracted_cm: number | null;
  thigh_cm: number | null;
  thigh_left_cm: number | null;
  thigh_right_cm: number | null;
  forearm_left_cm: number | null;
  forearm_right_cm: number | null;
  calf_cm: number | null;
  calf_left_cm: number | null;
  calf_right_cm: number | null;
  neck_cm: number | null;
  notes: string | null;
}

export interface SkinfoldAssessment {
  id: string;
  student_id: string;
  measurement_id: string | null;
  measured_at: string;
  chest_mm: number;
  midaxillary_mm: number;
  triceps_mm: number;
  subscapular_mm: number;
  abdominal_mm: number;
  suprailiac_mm: number;
  thigh_mm: number;
  sum7_mm: number;
  age_years: number | null;
  sex: BiologicalSex | null;
  body_density: number | null;
  estimated_body_fat_pct: number | null;
  formula_version: string;
  notes: string | null;
  created_at: string;
}

export interface DietMealItem {
  food: string;
  qty: number;
  unit: string;
  kcal?: number;
  p?: number;
  c?: number;
  f?: number;
}
export interface DietMeal {
  name: string;
  time?: string;
  /** Identificador estável (Etapa 8). Preenchido na geração/importação. */
  slot_key?: string;
  items: DietMealItem[];
  notes?: string;
}
export interface WorkoutExercise {
  name: string;
  sets: number;
  reps: string;
  rest_s?: number;
  notes?: string;
}
export interface WorkoutSession {
  day: string;
  focus: string;
  exercises: WorkoutExercise[];
}
export type PlanContent =
  | { meals: DietMeal[]; notes?: string }
  | { sessions: WorkoutSession[]; notes?: string }
  | Record<string, never>;

export interface Plan {
  id: string;
  student_id: string;
  kind: PlanKind;
  status: PlanStatus;
  version: number;
  title: string;
  content: PlanContent;
  target_kcal: number | null;
  target_protein_g: number | null;
  target_carbs_g: number | null;
  target_fat_g: number | null;
  created_by: AuthorKind;
  source: 'user_defined' | 'imported_professional' | 'imported_other' | 'cadia_assisted';
  ai_generation_id: string | null;
  ai_original_content?: PlanContent | null;
  starts_on: string | null;
  ends_on: string | null;
  created_at: string;
}

export interface Checkin {
  id: string;
  student_id: string;
  kind: 'daily' | 'weekly';
  reference_date: string;
  diet_adherence_pct: number | null;
  workout_completed: boolean | null;
  weight_kg: number | null;
  sleep_hours: number | null;
  water_liters: number | null;
  energy_level: number | null;
  mood: number | null;
  notes: string | null;
  created_at: string;
}

export interface Subscription {
  id: string;
  student_id: string | null;
  coach_id: string | null;
  product_id: string | null;
  status: SubscriptionStatus;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
}

export interface ConversationState {
  id: string;
  kind: ChannelKind;
  external_id: string;
  step: string;
  draft: Record<string, unknown>;
  expires_at: string | null;
}

/**
 * Cliente com service role: ignora RLS por definição. Só existe no servidor.
 * O painel web usa a chave anon com a sessão do coach, onde as políticas valem.
 */
export const db: SupabaseClient = createClient(
  config.SUPABASE_URL,
  config.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

/**
 * Erro de banco vira exceção — o supabase-js devolve `{ data, error }`.
 *
 * `data` entra como `unknown` de propósito: sem os tipos gerados do schema o
 * supabase-js infere `GenericStringError[]`, que brigaria com toda chamada.
 * A forma real é garantida pelas interfaces acima e pelas migrações.
 */
export function unwrap<T>(result: { data: unknown; error: unknown }): T {
  if (result.error) {
    const err = result.error as { message?: string; code?: string };
    throw new Error(`db: ${err.code ?? ''} ${err.message ?? String(result.error)}`.trim());
  }
  if (result.data === null || result.data === undefined) {
    throw new Error('db: consulta não retornou dados');
  }
  return result.data as T;
}

/** Igual a `unwrap`, mas aceita "nenhuma linha" como resultado legítimo. */
export function unwrapMaybe<T>(result: { data: unknown; error: unknown }): T | null {
  if (result.error) {
    const err = result.error as { message?: string; code?: string };
    // PGRST116 = .single() sem linhas. Aqui isso é ausência, não falha.
    if (err.code === 'PGRST116') return null;
    throw new Error(`db: ${err.code ?? ''} ${err.message ?? String(result.error)}`.trim());
  }
  return (result.data ?? null) as T | null;
}
