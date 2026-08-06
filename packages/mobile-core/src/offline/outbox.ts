export interface OutboxEntry<T = Record<string, unknown>> {
  operationId: string;
  kind: string;
  payload: T;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export interface OutboxStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export type OutboxSender<T> = (entry: OutboxEntry<T>) => Promise<void>;

/** Lazy import keeps the pure outbox testable in Node without Expo runtime modules. */
const defaultOutboxStorage: OutboxStorage = {
  async getItem(key) {
    const SecureStore = await import('expo-secure-store');
    return SecureStore.getItemAsync(key);
  },
  async setItem(key, value) {
    const SecureStore = await import('expo-secure-store');
    await SecureStore.setItemAsync(key, value);
  },
};

function operationId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return `op-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Small durable outbox for actions that are safe to replay. SecureStore is used
 * only as a bounded queue; the server remains authoritative and every entry has
 * an operation_id. This deliberately does not pretend to be a local database.
 */
export class MobileOutbox<T = Record<string, unknown>> {
  constructor(
    private readonly storage: OutboxStorage = defaultOutboxStorage,
    private readonly key = 'ascenda.student.outbox.v1',
  ) {}

  async list(): Promise<OutboxEntry<T>[]> {
    const raw = await this.storage.getItem(this.key);
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed as OutboxEntry<T>[] : [];
    } catch {
      return [];
    }
  }

  private async save(entries: OutboxEntry<T>[]): Promise<void> {
    await this.storage.setItem(this.key, JSON.stringify(entries.slice(0, 100)));
  }

  async enqueue(kind: string, payload: T, suppliedOperationId?: string): Promise<OutboxEntry<T>> {
    const entries = await this.list();
    const entry: OutboxEntry<T> = {
      operationId: suppliedOperationId ?? operationId(),
      kind,
      payload,
      createdAt: new Date().toISOString(),
      attempts: 0,
    };
    if (!entries.some((item) => item.operationId === entry.operationId)) {
      entries.push(entry);
      await this.save(entries);
    }
    return entry;
  }

  async drain(sender: OutboxSender<T>): Promise<{ sent: number; pending: number }> {
    const entries = await this.list();
    const pending: OutboxEntry<T>[] = [];
    let sent = 0;
    for (const entry of entries) {
      try {
        await sender(entry);
        sent += 1;
      } catch (error) {
        pending.push({ ...entry, attempts: entry.attempts + 1, lastError: error instanceof Error ? error.message : 'sync_failed' });
      }
    }
    await this.save(pending);
    return { sent, pending: pending.length };
  }
}
