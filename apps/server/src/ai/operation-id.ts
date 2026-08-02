import { randomUUID } from 'node:crypto';

export function resolveOperationId(operationId?: string): string {
  const candidate = operationId?.trim();
  return candidate && candidate.length <= 200 ? candidate : randomUUID();
}
