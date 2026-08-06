import { db, unwrap, unwrapMaybe, type Plan } from '../lib/db.js';
import { payloadHash } from './phase4.js';
import { deleteAllPhotos } from './media.js';

export function publishedDietPlan(plan: Plan | null) {
  if (!plan) return null;
  return {
    id: plan.id,
    version: plan.version,
    title: plan.title,
    content: plan.content,
    target_kcal: plan.target_kcal,
    target_protein_g: plan.target_protein_g,
    target_carbs_g: plan.target_carbs_g,
    target_fat_g: plan.target_fat_g,
    published_at: plan.approved_at ?? plan.created_at,
  };
}

export async function applyStudentNutritionOperation(input: {
  studentId: string;
  operationId: string;
  action: string;
  payload: Record<string, unknown>;
}) {
  const result = await db.rpc('apply_student_nutrition_operation', {
    p_student_id: input.studentId,
    p_operation_id: input.operationId,
    p_action: input.action,
    p_payload: input.payload,
    p_request_hash: payloadHash({ action: input.action, payload: input.payload }),
  });
  if (result.error) throw result.error;
  return result.data as Record<string, unknown>;
}

export async function applyStudentTrackingOperation(input: {
  studentId: string;
  operationId: string;
  entity: 'checkin' | 'measurement';
  payload: Record<string, unknown>;
}) {
  const result = await db.rpc('apply_student_tracking_operation', {
    p_student_id: input.studentId,
    p_operation_id: input.operationId,
    p_entity: input.entity,
    p_payload: input.payload,
    p_request_hash: payloadHash({ entity: input.entity, payload: input.payload }),
  });
  if (result.error) throw result.error;
  return result.data as Record<string, unknown>;
}

export async function listStudentNutrition(studentId: string, date: string) {
  const [adherence, todayEntries, favorites] = await Promise.all([
    db.from('student_nutrition_adherence').select('id, reference_date, followed_plan, water_liters')
      .eq('student_id', studentId).order('reference_date', { ascending: false }).limit(30).then((value) => unwrap<Record<string, unknown>[]>(value)),
    db.from('student_nutrition_entries').select('id, reference_date, meal_name, description, is_favorite, repeated_from_date, created_at')
      .eq('student_id', studentId).eq('reference_date', date).order('created_at').then((value) => unwrap<Record<string, unknown>[]>(value)),
    db.from('student_nutrition_entries').select('id, reference_date, meal_name, description, is_favorite, repeated_from_date, created_at')
      .eq('student_id', studentId).eq('is_favorite', true).order('created_at', { ascending: false }).limit(50).then((value) => unwrap<Record<string, unknown>[]>(value)),
  ]);
  return { adherence, todayEntries, favorites };
}

export async function getPrivacySnapshot(studentId: string, authUserId: string) {
  const [consentRows, exports, activeLink] = await Promise.all([
    db.from('student_privacy_consents').select('consent_kind, granted').eq('student_id', studentId)
      .then((value) => unwrap<{ consent_kind: string; granted: boolean }[]>(value)),
    db.from('student_data_export_requests').select('id, status, created_at').eq('auth_user_id', authUserId)
      .order('created_at', { ascending: false }).limit(10).then((value) => unwrap<Record<string, unknown>[]>(value)),
    db.from('billing_pro_links').select('id').eq('student_id', studentId).eq('status', 'active')
      .eq('consent_status', 'active').eq('content_access_enabled', true).maybeSingle().then((value) => unwrapMaybe<Record<string, unknown>>(value)),
  ]);
  const consents = {
    privacy: false,
    data_processing: false,
    communications: false,
    progress_photos: false,
    professional_sharing: Boolean(activeLink),
  };
  for (const row of consentRows) if (row.consent_kind in consents) consents[row.consent_kind as keyof typeof consents] = row.granted;
  return { consents, professional_sharing_active: Boolean(activeLink), export_requests: exports };
}

export async function updateStudentPrivacyConsents(studentId: string, values: Record<string, boolean>) {
  const now = new Date().toISOString();
  for (const [kind, granted] of Object.entries(values)) {
    await db.from('student_privacy_consents').upsert({
      student_id: studentId,
      consent_kind: kind,
      granted,
      granted_at: granted ? now : null,
      revoked_at: granted ? null : now,
      updated_at: now,
    }, { onConflict: 'student_id,consent_kind' });
  }
  if (values.professional_sharing !== undefined) {
    const link = unwrapMaybe<{ id: string; status: string }>(await db.from('billing_pro_links').select('id, status').eq('student_id', studentId).maybeSingle());
    if (link) {
      await db.from('billing_pro_links').update({
        consent_status: values.professional_sharing ? 'active' : 'revoked',
        content_access_enabled: values.professional_sharing,
        consent_updated_at: now,
      }).eq('id', link.id);
    }
  }
}

export async function requestStudentExport(authUserId: string, studentId: string, operationId: string) {
  const existing = unwrapMaybe<Record<string, unknown>>(await db.from('student_data_export_requests')
    .select('id, status, created_at').eq('auth_user_id', authUserId).eq('operation_id', operationId).maybeSingle());
  if (existing) return existing;
  return unwrap<Record<string, unknown>>(await db.from('student_data_export_requests').insert({
    auth_user_id: authUserId, student_id: studentId, operation_id: operationId,
  }).select('id, status, created_at').single());
}

/** Erases the student-owned graph after deleting private Storage objects. */
export async function deleteStudentAccount(studentId: string, authUserId: string, operationId: string) {
  const existing = unwrapMaybe<Record<string, unknown>>(await db.from('student_account_deletion_requests')
    .select('operation_id, status').eq('auth_user_id', authUserId).maybeSingle());
  if (existing) return existing;
  unwrap(await db.from('student_account_deletion_requests').insert({ auth_user_id: authUserId, operation_id: operationId }).select('id').single());
  await deleteAllPhotos(studentId);
  const deleted = await db.from('students').delete().eq('id', studentId).select('id').maybeSingle();
  if (deleted.error) {
    await db.from('student_account_deletion_requests').update({ status: 'failed' }).eq('auth_user_id', authUserId);
    throw deleted.error;
  }
  await db.from('student_account_deletion_requests').update({ completed_at: new Date().toISOString() }).eq('auth_user_id', authUserId);
  return { operation_id: operationId, status: 'accepted' };
}
