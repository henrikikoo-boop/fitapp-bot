import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';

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
export function createDrizzleConnection(connectionString = process.env.DATABASE_URL): DrizzleConnection {
  if (!connectionString) throw new Error('DATABASE_URL is required to create the Drizzle connection.');
  const pool = new Pool({ connectionString });
  return { db: drizzle(pool, { schema }), pool };
}
