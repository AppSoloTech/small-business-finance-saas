// Connection smoke-test: prove the server can reach local Postgres using .env
// values. Connects, runs a trivial query, prints a redacted summary, exits.
import { pool } from '../src/db/pool.ts';
import { dbConfig } from '../src/config/env.ts';

const cfg = dbConfig();

try {
  const { rows } = await pool.query(
    'SELECT version(), current_database() AS db, current_user AS usr',
  );
  console.log('✅ Postgres connection OK');
  console.log(`   host=${cfg.host}:${cfg.port} db=${rows[0].db} user=${rows[0].usr}`);
  console.log(`   ${rows[0].version}`);
} catch (err) {
  console.error('❌ Postgres connection FAILED');
  console.error(`   ${(err as Error).message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
