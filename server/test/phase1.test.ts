// Phase 1 verification. Spins up a fresh throwaway database, runs migrations
// against it, then checks: schema shape, default-category seeding, and
// per-tenant isolation. Proves migrations run cleanly on a fresh DB.
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { dbConfig, env } from '../src/config/env.ts';
import { migrateUp } from '../src/db/migrate.ts';
import { createTenant, tenantScope } from '../src/db/repository.ts';
import { seedAppSolo, DEFAULT_CATEGORIES } from '../src/db/seed.ts';

const TEST_DB = `${env.database}_test`;
let pool: pg.Pool;

async function withMaintenance(fn: (admin: pg.Pool) => Promise<void>): Promise<void> {
  const admin = new pg.Pool(dbConfig('postgres'));
  try {
    await fn(admin);
  } finally {
    await admin.end();
  }
}

before(async () => {
  await withMaintenance(async (admin) => {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${TEST_DB}`);
  });
  pool = new pg.Pool(dbConfig(TEST_DB));
  const ran = await migrateUp(pool);
  assert.ok(ran.length >= 1, 'at least one migration should run on a fresh DB');
});

after(async () => {
  if (pool) await pool.end();
  await withMaintenance(async (admin) => {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  });
});

test('migrations create all domain tables', async () => {
  const { rows } = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
  );
  const names = new Set(rows.map((r) => r.table_name));
  for (const t of ['tenants', 'users', 'categories', 'expenses', 'documents']) {
    assert.ok(names.has(t), `expected table "${t}" to exist`);
  }
});

test('migrations are idempotent (second up is a no-op)', async () => {
  const ran = await migrateUp(pool);
  assert.equal(ran.length, 0);
});

test('seedAppSolo seeds default categories idempotently', async () => {
  const first = await seedAppSolo(pool);
  assert.equal(first.inserted, DEFAULT_CATEGORIES.length);
  const repo = tenantScope(pool, first.tenant.id);
  const cats = await repo.listCategories();
  assert.equal(cats.length, DEFAULT_CATEGORIES.length);
  assert.ok(cats.every((c) => c.is_default));
  // Re-running inserts nothing new.
  const second = await seedAppSolo(pool);
  assert.equal(second.inserted, 0);
  assert.equal(second.tenant.id, first.tenant.id);
});

test('expense tax_year is derived from expense_date', async () => {
  const t = await createTenant(pool, 'Tax Year Co');
  const repo = tenantScope(pool, t.id);
  const e = await repo.createExpense({ expense_date: '2025-03-15', amount: '42.00' });
  assert.equal(e.tax_year, 2025);
});

test('per-tenant isolation: one tenant cannot read another tenant rows', async () => {
  const a = await createTenant(pool, 'Tenant A');
  const b = await createTenant(pool, 'Tenant B');
  const repoA = tenantScope(pool, a.id);
  const repoB = tenantScope(pool, b.id);

  const expenseA = await repoA.createExpense({
    expense_date: '2025-01-10',
    amount: '100.00',
    vendor: 'A-only Vendor',
  });

  // B sees none of A's expenses, by listing or by direct id lookup.
  assert.equal((await repoB.listExpenses()).length, 0);
  assert.equal(await repoB.getExpense(expenseA.id), undefined);

  // A sees its own.
  const listA = await repoA.listExpenses();
  assert.equal(listA.length, 1);
  assert.equal(listA[0].id, expenseA.id);
});

test('per-tenant isolation: cannot assign another tenant category to an expense', async () => {
  const a = await createTenant(pool, 'Cat Owner');
  const b = await createTenant(pool, 'Cat Borrower');
  const catA = await tenantScope(pool, a.id).createCategory('A Private Category');

  await assert.rejects(
    () => tenantScope(pool, b.id).createExpense({
      expense_date: '2025-02-01',
      amount: '10.00',
      category_id: catA.id,
    }),
    /does not belong to this tenant/,
  );
});
