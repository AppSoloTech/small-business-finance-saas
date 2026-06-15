// Default, tax-relevant expense categories. Seeded per-tenant and editable by
// the user afterwards (categories are user-editable per project conventions).
import type { Pool, PoolClient } from 'pg';
import { createTenant, getTenantByName, getUserByEmail, createUser, type Tenant } from './repository.ts';
import { hashPassword } from '../auth/password.ts';
import { env } from '../config/env.ts';

type Db = Pool | PoolClient;

export const DEFAULT_CATEGORIES = [
  'Advertising',
  'Office Supplies',
  'Software & Subscriptions',
  'Travel',
  'Meals',
  'Utilities',
  'Rent & Lease',
  'Professional Services',
  'Equipment',
  'Insurance',
  'Bank & Merchant Fees',
  'Education & Training',
  'Vehicle & Mileage',
  'Taxes & Licenses',
  'Other',
] as const;

// Idempotent: re-running adds only categories that are missing for the tenant.
export async function seedDefaultCategories(db: Db, tenantId: string): Promise<number> {
  let inserted = 0;
  for (const name of DEFAULT_CATEGORIES) {
    const r = await db.query(
      `INSERT INTO categories(tenant_id, name, is_default)
       VALUES ($1, $2, true)
       ON CONFLICT (tenant_id, name) DO NOTHING`,
      [tenantId, name],
    );
    inserted += r.rowCount ?? 0;
  }
  return inserted;
}

// Idempotent: ensures a demo user exists for the tenant. Returns true if created.
export async function seedDemoUser(db: Db, tenantId: string): Promise<boolean> {
  const existing = await getUserByEmail(db, env.demoEmail);
  if (existing) return false;
  const passwordHash = await hashPassword(env.demoPassword);
  await createUser(db, { tenantId, email: env.demoEmail, passwordHash, role: 'owner' });
  return true;
}

// Idempotent demo seed: ensures the AppSolo LLC tenant exists with defaults and
// a login user.
export async function seedAppSolo(
  db: Db,
): Promise<{ tenant: Tenant; inserted: number; userCreated: boolean }> {
  const existing = await getTenantByName(db, 'AppSolo LLC');
  const tenant = existing ?? (await createTenant(db, 'AppSolo LLC'));
  const inserted = await seedDefaultCategories(db, tenant.id);
  const userCreated = await seedDemoUser(db, tenant.id);
  return { tenant, inserted, userCreated };
}
