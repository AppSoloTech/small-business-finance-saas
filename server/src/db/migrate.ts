// Minimal forward/backward SQL migration runner. Each .sql file in migrations/
// is applied once, inside a transaction, and recorded in schema_migrations.
// A matching <name>.down.sql (optional) is run on rollback. No ad-hoc schema
// edits: every change is a new migration file.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = path.resolve(here, '../../migrations');

async function ensureTable(pool: Pool): Promise<void> {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name text PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`,
  );
}

function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql') && !f.endsWith('.down.sql'))
    .sort();
}

export async function migrateUp(pool: Pool): Promise<string[]> {
  await ensureTable(pool);
  const applied = new Set(
    (await pool.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name as string),
  );
  const ran: string[] = [];
  for (const file of migrationFiles()) {
    if (applied.has(file)) continue;
    const sql = readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      ran.push(file);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
  return ran;
}

export async function migrateDown(pool: Pool): Promise<string | null> {
  await ensureTable(pool);
  const last = await pool.query(
    'SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1',
  );
  if (last.rowCount === 0) return null;
  const name = last.rows[0].name as string;
  const downFile = path.join(MIGRATIONS_DIR, name.replace(/\.sql$/, '.down.sql'));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    try {
      await client.query(readFileSync(downFile, 'utf8'));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    await client.query('DELETE FROM schema_migrations WHERE name = $1', [name]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  return name;
}
