// Phase 0 smoke-test: prove the server can reach local Postgres using .env
// values. Connects, runs a trivial query, prints a redacted summary, exits.
import { pool, dbConfig } from '../src/config/db.js';

try {
  const { rows } = await pool.query('SELECT version(), current_database() AS db, current_user AS usr');
  console.log('✅ Postgres connection OK');
  console.log(`   host=${dbConfig.host}:${dbConfig.port} db=${rows[0].db} user=${rows[0].usr}`);
  console.log(`   ${rows[0].version}`);
  process.exitCode = 0;
} catch (err) {
  console.error('❌ Postgres connection FAILED');
  console.error(`   ${err.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
