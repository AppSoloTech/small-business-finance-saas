// Phase 4 verification. Exercises expense filtering, the grouped summary, and
// CSV/PDF export (scoped by tax year) against a fresh DB, plus tenant isolation.
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { dbConfig, env } from '../src/config/env.ts';
import { migrateUp } from '../src/db/migrate.ts';
import { createTenant, tenantScope } from '../src/db/repository.ts';
import { createApp } from '../src/app.ts';
import { LocalStorageProvider } from '../src/storage/LocalStorageProvider.ts';

const TEST_DB = `${env.database}_test_reports`;
let pool: pg.Pool;
let server: Server;
let baseUrl: string;
let uploadDir: string;
let tenantA: string;
let tenantB: string;
let foodCat: string;
let travelCat: string;

async function withMaintenance(fn: (admin: pg.Pool) => Promise<void>): Promise<void> {
  const admin = new pg.Pool(dbConfig('postgres'));
  try {
    await fn(admin);
  } finally {
    await admin.end();
  }
}

async function get(
  apiPath: string,
  tenantId: string,
): Promise<{ status: number; headers: Headers; text: string }> {
  const res = await fetch(`${baseUrl}${apiPath}`, { headers: { 'X-Tenant-Id': tenantId } });
  return { status: res.status, headers: res.headers, text: await res.text() };
}

before(async () => {
  await withMaintenance(async (admin) => {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${TEST_DB}`);
  });
  pool = new pg.Pool(dbConfig(TEST_DB));
  await migrateUp(pool);
  tenantA = (await createTenant(pool, 'Tenant A')).id;
  tenantB = (await createTenant(pool, 'Tenant B')).id;

  const repoA = tenantScope(pool, tenantA);
  foodCat = (await repoA.createCategory('Meals')).id;
  travelCat = (await repoA.createCategory('Travel')).id;

  // 2025 data for A.
  await repoA.createExpense({ expense_date: '2025-01-05', amount: '100.00', vendor: 'Cafe', category_id: foodCat });
  await repoA.createExpense({ expense_date: '2025-02-10', amount: '50.00', vendor: 'Cafe', category_id: foodCat });
  await repoA.createExpense({ expense_date: '2025-03-15', amount: '300.00', vendor: 'Airline', category_id: travelCat });
  await repoA.createExpense({ expense_date: '2025-04-20', amount: '20.00', vendor: 'Misc' });
  // 2024 data for A (should never appear in 2025 reports).
  await repoA.createExpense({ expense_date: '2024-06-01', amount: '999.00', vendor: 'OldVendor', category_id: travelCat });
  // B has its own 2025 data that must never leak into A's reports.
  await tenantScope(pool, tenantB).createExpense({ expense_date: '2025-05-01', amount: '777.00', vendor: 'B-Vendor' });

  uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'smb-reports-'));
  server = createServer(createApp(pool, new LocalStorageProvider(uploadDir)));
  await new Promise<void>((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (pool) await pool.end();
  if (uploadDir) await fs.rm(uploadDir, { recursive: true, force: true });
  await withMaintenance(async (admin) => {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  });
});

test('filter by tax_year returns only that year', async () => {
  const r = await get('/api/expenses?tax_year=2025', tenantA);
  assert.equal(r.status, 200);
  const rows = JSON.parse(r.text) as { tax_year: number }[];
  assert.equal(rows.length, 4);
  assert.ok(rows.every((e) => e.tax_year === 2025));
});

test('filter by category and vendor (case-insensitive), combinable', async () => {
  const byCat = JSON.parse((await get(`/api/expenses?category_id=${foodCat}`, tenantA)).text);
  assert.equal((byCat as unknown[]).length, 2);

  const byVendor = JSON.parse((await get('/api/expenses?vendor=cafe', tenantA)).text);
  assert.equal((byVendor as unknown[]).length, 2);

  const combined = JSON.parse(
    (await get(`/api/expenses?tax_year=2025&category_id=${travelCat}`, tenantA)).text,
  );
  assert.equal((combined as { vendor: string }[]).length, 1);
  assert.equal((combined as { vendor: string }[])[0].vendor, 'Airline');
});

test('invalid filter values -> 400', async () => {
  assert.equal((await get('/api/expenses?tax_year=20x5', tenantA)).status, 400);
  assert.equal((await get('/api/expenses?category_id=not-a-uuid', tenantA)).status, 400);
});

test('summary groups and totals correctly for a tax year', async () => {
  const r = await get('/api/reports/summary?tax_year=2025', tenantA);
  assert.equal(r.status, 200);
  const s = JSON.parse(r.text) as {
    tax_year: number;
    total: string;
    count: number;
    by_category: { category_name: string; total: string }[];
    by_vendor: { vendor: string; total: string }[];
  };
  assert.equal(s.tax_year, 2025);
  assert.equal(s.count, 4);
  assert.equal(Number(s.total), 470); // 100+50+300+20
  const meals = s.by_category.find((c) => c.category_name === 'Meals');
  assert.equal(Number(meals?.total), 150);
  const cafe = s.by_vendor.find((v) => v.vendor === 'Cafe');
  assert.equal(Number(cafe?.total), 150);
});

test('summary/export require tax_year (400 if missing/invalid)', async () => {
  assert.equal((await get('/api/reports/summary', tenantA)).status, 400);
  assert.equal((await get('/api/reports/export?format=csv', tenantA)).status, 400);
  assert.equal((await get('/api/reports/export?tax_year=2025', tenantA)).status, 400); // no format
});

test('CSV export: valid file, header + one row per expense, scoped to tax year', async () => {
  const r = await get('/api/reports/export?tax_year=2025&format=csv', tenantA);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type') ?? '', /text\/csv/);
  assert.match(r.headers.get('content-disposition') ?? '', /filename="expenses-2025\.csv"/);
  const lines = r.text.trim().split('\r\n');
  assert.match(lines[0], /^Date,Vendor,Category,Payment Method,Amount,Tax Year,Has Documentation,Notes$/);
  assert.equal(lines.length, 1 + 4); // header + 4 expenses in 2025
  assert.ok(!r.text.includes('999.00'), 'must not include 2024 data');
  assert.ok(!r.text.includes('777.00'), 'must not include tenant B data');
});

test('PDF export: valid %PDF file for a tax year', async () => {
  const res = await fetch(`${baseUrl}/api/reports/export?tax_year=2025&format=pdf`, {
    headers: { 'X-Tenant-Id': tenantA },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.match(res.headers.get('content-disposition') ?? '', /filename="expenses-2025\.pdf"/);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(buf.length > 500);
});

test('reports are tenant-isolated', async () => {
  // B's 2025 summary sees only B's single 777 expense, never A's.
  const r = await get('/api/reports/summary?tax_year=2025', tenantB);
  const s = JSON.parse(r.text) as { count: number; total: string };
  assert.equal(s.count, 1);
  assert.equal(Number(s.total), 777);

  const csv = await get('/api/reports/export?tax_year=2025&format=csv', tenantB);
  assert.ok(!csv.text.includes('Airline'), 'B export must not contain A data');
});
