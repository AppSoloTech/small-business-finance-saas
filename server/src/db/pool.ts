import pg from 'pg';
import { dbConfig, env } from '../config/env.ts';

// numeric(12,2) comes back as a string by default; keep that to avoid float
// rounding on money. Callers convert as needed.

export function createPool(databaseName?: string): pg.Pool {
  return new pg.Pool(dbConfig(databaseName));
}

export const pool = createPool();
export { env };
