// CLI: `node scripts/migrate.ts up|down` against the .env database.
import { createPool, env } from '../src/db/pool.ts';
import { migrateUp, migrateDown } from '../src/db/migrate.ts';

const direction = process.argv[2] ?? 'up';
const pool = createPool();

try {
  if (direction === 'up') {
    const ran = await migrateUp(pool);
    console.log(
      ran.length ? `✅ applied ${ran.length} migration(s): ${ran.join(', ')}` : '✅ up to date',
      `(db=${env.database})`,
    );
  } else if (direction === 'down') {
    const name = await migrateDown(pool);
    console.log(name ? `✅ rolled back ${name}` : '✅ nothing to roll back', `(db=${env.database})`);
  } else {
    console.error(`unknown direction "${direction}" (use up|down)`);
    process.exitCode = 1;
  }
} catch (err) {
  console.error('❌ migration failed:', (err as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
