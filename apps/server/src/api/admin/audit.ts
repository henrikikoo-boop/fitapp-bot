import { db, unwrap } from '../../lib/db.js';

/** Toda ação mutável da Admin API grava aqui — sem exceção (cadia-refactor.md §10). */
export async function recordAdminAction(input: {
  adminUserId: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  reason?: string | null;
  before?: unknown;
  after?: unknown;
  ipAddress?: string | null;
}): Promise<void> {
  unwrap(
    await db
      .from('admin_audit_log')
      .insert({
        admin_user_id: input.adminUserId,
        action: input.action,
        target_type: input.targetType,
        target_id: input.targetId ?? null,
        reason: input.reason ?? null,
        before: input.before === undefined ? null : (input.before as object),
        after: input.after === undefined ? null : (input.after as object),
        ip_address: input.ipAddress ?? null,
      })
      .select('id')
      .single(),
  );
}
