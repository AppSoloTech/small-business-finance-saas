// CLI: `node scripts/seed.ts` — idempotently seeds the AppSolo LLC demo tenant
// with the default tax-relevant categories.
import { createPool } from '../src/db/pool.ts';
import { seedAppSolo } from '../src/db/seed.ts';

const pool = createPool();

try {
  const { tenant, inserted } = await seedAppSolo(pool);
  console.log(`✅ seeded tenant "${tenant.name}" (${tenant.id}); added ${inserted} default categories`);
} catch (err) {
  console.error('❌ seed failed:', (err as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
