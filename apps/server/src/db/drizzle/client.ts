import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';
import { config } from '../../config.js';

export type DrizzleDatabase = NodePgDatabase<typeof schema>;

export interface DrizzleConnection {
  db: DrizzleDatabase;
  pool: Pool;
}

/**
 * Creates an explicitly requested PostgreSQL connection.
 *
 * No pool is created during module import, so an absent DATABASE_URL cannot
 * make API startup fail. Callers own the returned pool and must close it.
 */
export function createDrizzleConnection(
  connectionString = config.DATABASE_URL ?? process.env.DATABASE_URL,
): DrizzleConnection {
  if (!connectionString) throw new Error('DATABASE_URL is required to create the Drizzle connection.');
  const pool = new Pool({
    connectionString,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: 'fitapp-server',
  });
  return { db: drizzle(pool, { schema }), pool };
}

let sharedConnection: DrizzleConnection | null = null;

/** One live pool per process, shared by repositories and worker handlers. */
export function getDrizzleConnection(): DrizzleConnection {
  return sharedConnection ??= createDrizzleConnection();
}

export async function closeDrizzleConnection(): Promise<void> {
  if (!sharedConnection) return;
  await sharedConnection.pool.end();
  sharedConnection = null;
}
