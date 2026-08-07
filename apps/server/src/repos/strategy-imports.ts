import { sql } from 'drizzle-orm';
import { getDrizzleConnection } from '../db/drizzle/client.js';
import type { AiStrategyImport } from '@fitapp/contracts';

export type StrategyImportSourceKind = 'text' | 'image' | 'pdf';
export type StrategyImportStatus = 'pending' | 'extracting' | 'ready_for_review' | 'confirmed' | 'rejected' | 'failed';

export interface StrategyImport {
  id: string;
  student_id: string;
  source_kind: StrategyImportSourceKind;
  status: StrategyImportStatus;
  raw_text: string | null;
  source_photo_path: string | null;
  source_pdf_path: string | null;
  extracted_draft: AiStrategyImport | null;
  extraction_error: string | null;
  ai_generation_id: string | null;
  plan_id: string | null;
  confirmed_at: string | null;
  created_at: string;
}

export async function createStrategyImport(input: {
  studentId: string;
  sourceKind: StrategyImportSourceKind;
  rawText?: string | null;
  sourcePhotoPath?: string | null;
  sourcePdfPath?: string | null;
}): Promise<StrategyImport> {
  const rows = (await getDrizzleConnection().db.execute(sql`
    insert into strategy_imports (student_id, source_kind, status, raw_text, source_photo_path, source_pdf_path)
    values (${input.studentId}, ${input.sourceKind}, 'pending', ${input.rawText ?? null}, ${input.sourcePhotoPath ?? null}, ${input.sourcePdfPath ?? null})
    returning *
  `)).rows as unknown as StrategyImport[];
  return rows[0]!;
}

export async function getStrategyImport(id: string, studentId: string): Promise<StrategyImport | null> {
  const rows = (await getDrizzleConnection().db.execute(sql`
    select * from strategy_imports where id = ${id} and student_id = ${studentId} limit 1
  `)).rows as unknown as StrategyImport[];
  return rows[0] ?? null;
}

export async function markStrategyImportExtracting(id: string): Promise<void> {
  await getDrizzleConnection().db.execute(sql`
    update strategy_imports set status = 'extracting', updated_at = now() where id = ${id}
  `);
}

export async function completeStrategyImportExtraction(input: {
  id: string;
  draft: AiStrategyImport;
  aiGenerationId: string | null;
}): Promise<void> {
  await getDrizzleConnection().db.execute(sql`
    update strategy_imports set
      status = 'ready_for_review', extracted_draft = ${JSON.stringify(input.draft)}::jsonb,
      ai_generation_id = ${input.aiGenerationId}, updated_at = now()
    where id = ${input.id}
  `);
}

export async function failStrategyImportExtraction(id: string, error: string): Promise<void> {
  await getDrizzleConnection().db.execute(sql`
    update strategy_imports set status = 'failed', extraction_error = ${error.slice(0, 2000)}, updated_at = now()
    where id = ${id}
  `);
}

export async function confirmStrategyImport(id: string, planId: string): Promise<void> {
  await getDrizzleConnection().db.execute(sql`
    update strategy_imports set status = 'confirmed', plan_id = ${planId}, confirmed_at = now(), updated_at = now()
    where id = ${id}
  `);
}

export async function rejectStrategyImport(id: string): Promise<void> {
  await getDrizzleConnection().db.execute(sql`
    update strategy_imports set status = 'rejected', updated_at = now() where id = ${id}
  `);
}
