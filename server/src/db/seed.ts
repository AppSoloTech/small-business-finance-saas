// Default, tax-relevant expense categories. Seeded per-tenant and editable by
// the user afterwards (categories are user-editable per project conventions).
import type { Pool, PoolClient } from 'pg';
import { createTenant, getTenantByName, type Tenant } from './repository.ts';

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

// Idempotent demo seed: ensures the AppSolo LLC tenant exists with defaults.
export async function seedAppSolo(db: Db): Promise<{ tenant: Tenant; inserted: number }> {
  const existing = await getTenantByName(db, 'AppSolo LLC');
  const tenant = existing ?? (await createTenant(db, 'AppSolo LLC'));
  const inserted = await seedDefaultCategories(db, tenant.id);
  return { tenant, inserted };
}
