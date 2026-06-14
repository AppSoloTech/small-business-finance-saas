// Phase 2 API verification. Boots the Express app against a fresh throwaway DB
// and exercises every expense CRUD path, category listing, tenant-context
// rejection, input validation, and cross-tenant isolation over HTTP.
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { dbConfig, env } from '../src/config/env.ts';
import { migrateUp } from '../src/db/migrate.ts';
import { createTenant, tenantScope } from '../src/db/repository.ts';
import { seedDefaultCategories } from '../src/db/seed.ts';
import { createApp } from '../src/app.ts';

const TEST_DB = `${env.database}_test_api`;
let pool: pg.Pool;
let server: Server;
let baseUrl: string;
let tenantA: string;
let tenantB: string;
let categoryA: string;

async function withMaintenance(fn: (admin: pg.Pool) => Promise<void>): Promise<void> {
  const admin = new pg.Pool(dbConfig('postgres'));
  try {
    await fn(admin);
  } finally {
    await admin.end();
  }
}

interface ApiResponse {
  status: number;
  body: unknown;
}

async function api(
  method: string,
  path: string,
  opts: { tenantId?: string; body?: unknown } = {},
): Promise<ApiResponse> {
  const headers: Record<string, string> = {};
  if (opts.tenantId) headers['X-Tenant-Id'] = opts.tenantId;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

before(async () => {
  await withMaintenance(async (admin) => {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${TEST_DB}`);
  });
  pool = new pg.Pool(dbConfig(TEST_DB));
  await migrateUp(pool);

  const a = await createTenant(pool, 'Tenant A');
  const b = await createTenant(pool, 'Tenant B');
  tenantA = a.id;
  tenantB = b.id;
  await seedDefaultCategories(pool, tenantA);
  await seedDefaultCategories(pool, tenantB);
  categoryA = (await tenantScope(pool, tenantA).listCategories())[0].id;

  server = createServer(createApp(pool));
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (pool) await pool.end();
  await withMaintenance(async (admin) => {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  });
});

test('tenant context: missing header -> 400', async () => {
  const r = await api('GET', '/api/expenses');
  assert.equal(r.status, 400);
});

test('tenant context: malformed tenant id -> 400', async () => {
  const r = await api('GET', '/api/expenses', { tenantId: 'not-a-uuid' });
  assert.equal(r.status, 400);
});

test('tenant context: unknown tenant -> 404', async () => {
  const r = await api('GET', '/api/expenses', {
    tenantId: '00000000-0000-0000-0000-000000000000',
  });
  assert.equal(r.status, 404);
});

test('GET /api/categories lists tenant categories', async () => {
  const r = await api('GET', '/api/categories', { tenantId: tenantA });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body));
  assert.ok((r.body as unknown[]).length > 0);
});

test('POST /api/expenses creates an expense (201) with derived tax_year', async () => {
  const r = await api('POST', '/api/expenses', {
    tenantId: tenantA,
    body: { expense_date: '2025-04-01', amount: 125.5, vendor: 'Acme', category_id: categoryA },
  });
  assert.equal(r.status, 201);
  const body = r.body as Record<string, unknown>;
  assert.equal(body.tax_year, 2025);
  assert.equal(body.vendor, 'Acme');
  assert.equal(body.category_id, categoryA);
});

test('POST validation: negative amount, missing/bad date -> 400', async () => {
  const neg = await api('POST', '/api/expenses', {
    tenantId: tenantA,
    body: { expense_date: '2025-04-01', amount: -5 },
  });
  assert.equal(neg.status, 400);

  const noDate = await api('POST', '/api/expenses', {
    tenantId: tenantA,
    body: { amount: 5 },
  });
  assert.equal(noDate.status, 400);

  const badDate = await api('POST', '/api/expenses', {
    tenantId: tenantA,
    body: { expense_date: '2025-13-40', amount: 5 },
  });
  assert.equal(badDate.status, 400);
});

test('POST with out-of-tenant category_id -> 400', async () => {
  const r = await api('POST', '/api/expenses', {
    tenantId: tenantB,
    body: { expense_date: '2025-04-01', amount: 10, category_id: categoryA },
  });
  assert.equal(r.status, 400);
});

test('full CRUD lifecycle for an expense', async () => {
  const created = await api('POST', '/api/expenses', {
    tenantId: tenantA,
    body: { expense_date: '2025-05-02', amount: 50, vendor: 'Lifecycle' },
  });
  assert.equal(created.status, 201);
  const id = (created.body as { id: string }).id;

  const list = await api('GET', '/api/expenses', { tenantId: tenantA });
  assert.equal(list.status, 200);
  assert.ok((list.body as { id: string }[]).some((e) => e.id === id));

  const got = await api('GET', `/api/expenses/${id}`, { tenantId: tenantA });
  assert.equal(got.status, 200);

  const updated = await api('PUT', `/api/expenses/${id}`, {
    tenantId: tenantA,
    body: { amount: 75.25, notes: 'updated' },
  });
  assert.equal(updated.status, 200);
  assert.equal((updated.body as { amount: string }).amount, '75.25');
  assert.equal((updated.body as { notes: string }).notes, 'updated');

  const del = await api('DELETE', `/api/expenses/${id}`, { tenantId: tenantA });
  assert.equal(del.status, 204);

  const gone = await api('GET', `/api/expenses/${id}`, { tenantId: tenantA });
  assert.equal(gone.status, 404);
});

test('unknown id -> 404 on GET/PUT/DELETE', async () => {
  const missing = '11111111-1111-1111-1111-111111111111';
  assert.equal((await api('GET', `/api/expenses/${missing}`, { tenantId: tenantA })).status, 404);
  assert.equal(
    (await api('PUT', `/api/expenses/${missing}`, { tenantId: tenantA, body: { amount: 1 } }))
      .status,
    404,
  );
  assert.equal(
    (await api('DELETE', `/api/expenses/${missing}`, { tenantId: tenantA })).status,
    404,
  );
});

test('cross-tenant isolation: tenant B gets 404 on tenant A expense', async () => {
  const created = await api('POST', '/api/expenses', {
    tenantId: tenantA,
    body: { expense_date: '2025-06-01', amount: 200, vendor: 'A-secret' },
  });
  const id = (created.body as { id: string }).id;

  assert.equal((await api('GET', `/api/expenses/${id}`, { tenantId: tenantB })).status, 404);
  assert.equal(
    (await api('PUT', `/api/expenses/${id}`, { tenantId: tenantB, body: { amount: 1 } })).status,
    404,
  );
  assert.equal((await api('DELETE', `/api/expenses/${id}`, { tenantId: tenantB })).status, 404);

  // A still has it untouched.
  const stillThere = await api('GET', `/api/expenses/${id}`, { tenantId: tenantA });
  assert.equal(stillThere.status, 200);
  assert.equal((stillThere.body as { amount: string }).amount, '200.00');
});
