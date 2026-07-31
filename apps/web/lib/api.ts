'use client';

import { createClient } from './supabase';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/**
 * Chamada autenticada à API.
 *
 * O token vem da sessão do Supabase a cada request em vez de ficar guardado
 * em memória — assim um token expirado é renovado pelo próprio cliente antes
 * de sair, e não vira um 401 na cara do usuário.
 */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;

  if (!token) throw new ApiError('sessão expirada', 401);

  const response = await fetch(`${API_URL}/api${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...init?.headers,
    },
    cache: 'no-store',
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(body.error ?? `erro ${response.status}`, response.status);
  }

  return response.json() as Promise<T>;
}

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
  waist_cm: number | null;
  hip_cm: number | null;
  chest_cm: number | null;
  arm_cm: number | null;
  thigh_cm: number | null;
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
