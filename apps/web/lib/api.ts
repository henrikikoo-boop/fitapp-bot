'use client';

import { ApiClient, ApiError as SdkApiError } from '@fitapp/sdk';
import type { StudentsListResponse, CoachSummaryResponse, CoachStudentsResponse, CoachInboxResponse, CoachNotificationPreferences, CoachNotificationPreferencesPatch } from '@fitapp/contracts';
import { createClient } from './supabase';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

export class ApiError extends SdkApiError {}

const auth = {
  getAccessToken: async () => {
    const { data } = await createClient().auth.getSession();
    return data.session?.access_token ?? null;
  },
  refreshAccessToken: async () => {
    const { data } = await createClient().auth.refreshSession();
    return data.session?.access_token ?? null;
  },
};

const client = new ApiClient({ baseUrl: `${API_URL}/api`, auth });
const v1Client = new ApiClient({ baseUrl: `${API_URL}/v1`, auth });

/**
 * Chamada autenticada à API.
 *
 * O token vem da sessão do Supabase a cada request em vez de ficar guardado
 * em memória — assim um token expirado é renovado pelo próprio cliente antes
 * de sair, e não vira um 401 na cara do usuário.
 */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const { data } = await createClient().auth.getSession();
  if (!data.session?.access_token) throw new ApiError('sessão expirada', 401);
  return client.request<T>(path, { ...init, cache: 'no-store' });
}

/** Typed clients for the additive `/v1` surface; legacy helpers remain above. */
export const apiV1 = {
  listStudents: (): Promise<StudentsListResponse> => v1Client.listStudents(),
  getProfile: () => v1Client.getProfile(),
  getCoachSummary: (): Promise<CoachSummaryResponse> => v1Client.getCoachSummary(),
  listCoachStudents: (options: { cursor?: string; limit?: number; q?: string; risk?: string } = {}): Promise<CoachStudentsResponse> => v1Client.listCoachStudents(options),
  getCoachInbox: (options: { cursor?: string; limit?: number } = {}): Promise<CoachInboxResponse> => v1Client.getCoachInbox(options),
  getCoachNotificationPreferences: (): Promise<CoachNotificationPreferences> => v1Client.getCoachNotificationPreferences(),
  updateCoachNotificationPreferences: (input: CoachNotificationPreferencesPatch): Promise<CoachNotificationPreferences> => v1Client.updateCoachNotificationPreferences(input),
};

// --- tipos compartilhados com a API ------------------------------------------

export interface Student {
  id: string;
  full_name: string | null;
  profile: 'basic' | 'ai' | 'coached';
  status: 'pending_anamnesis' | 'active' | 'paused' | 'churned';
  created_at: string;
  last_checkin_at?: string | null;
  birth_date: string | null;
  height_cm: number | null;
  sex: 'female' | 'male' | 'other' | null;
}

export interface Plan {
  id: string;
  student_id: string;
  kind: 'diet' | 'workout';
  status: 'draft' | 'pending_review' | 'active' | 'archived';
  version: number;
  title: string;
  content: Record<string, unknown>;
  target_kcal: number | null;
  target_protein_g: number | null;
  target_carbs_g: number | null;
  target_fat_g: number | null;
  created_by: 'coach' | 'ai' | 'student' | 'system';
  ai_generation_id?: string | null;
  review_diff?: { changed: boolean; changed_fields: string[]; summary: string } | null;
  created_at: string;
  student_name?: string | null;
}

export interface Checkin {
  id: string;
  reference_date: string;
  diet_adherence_pct: number | null;
  workout_completed: boolean | null;
  weight_kg: number | null;
  energy_level: number | null;
  notes: string | null;
}

export interface Measurement {
  id: string;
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
  sex: 'female' | 'male' | 'other' | null;
  body_density: number | null;
  estimated_body_fat_pct: number | null;
  formula_version: string;
  notes: string | null;
}

export interface Anamnesis {
  id: string;
  weight_kg: number | null;
  activity_level: string | null;
  goal: string | null;
  training_days_per_week: number | null;
  has_chronic_condition: boolean;
  chronic_conditions: string[];
  takes_medication: boolean;
  medications: string[];
  food_allergies: string[];
  dietary_restrictions: string[];
  injuries: string[];
  is_pregnant_or_breastfeeding: boolean;
  completed_at: string | null;
}

export interface Progress {
  checkinCount: number;
  adherenceRatePct: number;
  avgDietAdherencePct: number | null;
  workoutsCompleted: number;
  weightChangeKg: number | null;
  firstWeightKg: number | null;
  lastWeightKg: number | null;
  currentStreakDays: number;
}

export interface BodyComposition {
  weightKg: number;
  bodyFatPct: number;
  fatMassKg: number;
  fatFreeMassKg: number;
  measuredAt: string;
  weightMeasuredAt: string;
  sum7Mm: number;
  formulaVersion: string;
}

export interface FinanceSummary {
  currency: string;
  netThisMonthCents: number;
  netAllTimeCents: number;
  paidInvoices: number;
  failedInvoices: number;
  activeSubscriptions: number;
  activeStudents: number;
  seatLimit: number;
}

export function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('pt-BR');
}
