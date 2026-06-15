// Phase 2 API verification (updated for Phase 5 auth). Boots the Express app
// against a fresh throwaway DB and exercises every expense CRUD path, category
// listing, input validation, and cross-tenant isolation over HTTP using bearer
// tokens obtained via login.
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
import { tenantScope } from '../src/db/repository.ts';
import { seedDefaultCategories } from '../src/db/seed.ts';
import { createApp } from '../src/app.ts';
import { LocalStorageProvider } from '../src/storage/LocalStorageProvider.ts';
import { makeTenantUser, login } from './helpers.ts';

const TEST_DB = `${env.database}_test_api`;
let pool: pg.Pool;
let server: Server;
let baseUrl: string;
let uploadDir: string;
let tokenA: string;
let tokenB: string;
let tenantA: string;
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
  apiPath: string,
  opts: { token?: string; body?: unknown } = {},
): Promise<ApiResponse> {
  const headers: Record<string, string> = {};
  if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${apiPath}`, {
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

  const a = await makeTenantUser(pool, 'Tenant A', 'a@example.com');
  const b = await makeTenantUser(pool, 'Tenant B', 'b@example.com');
  tenantA = a.tenantId;
  await seedDefaultCategories(pool, a.tenantId);
  await seedDefaultCategories(pool, b.tenantId);
  categoryA = (await tenantScope(pool, tenantA).listCategories())[0].id;

  uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'smb-api-'));
  server = createServer(createApp(pool, new LocalStorageProvider(uploadDir)));
  await new Promise<void>((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  tokenA = await login(baseUrl, a.email, a.password);
  tokenB = await login(baseUrl, b.email, b.password);
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (pool) await pool.end();
  if (uploadDir) await fs.rm(uploadDir, { recursive: true, force: true });
  await withMaintenance(async (admin) => {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  });
});

test('unauthenticated request -> 401', async () => {
  const r = await api('GET', '/api/expenses');
  assert.equal(r.status, 401);
});

test('invalid token -> 401', async () => {
  const r = await api('GET', '/api/expenses', { token: 'garbage.token.value' });
  assert.equal(r.status, 401);
});

test('GET /api/categories lists tenant categories', async () => {
  const r = await api('GET', '/api/categories', { token: tokenA });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body));
  assert.ok((r.body as unknown[]).length > 0);
});

test('POST /api/expenses creates an expense (201) with derived tax_year', async () => {
  const r = await api('POST', '/api/expenses', {
    token: tokenA,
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
    token: tokenA,
    body: { expense_date: '2025-04-01', amount: -5 },
  });
  assert.equal(neg.status, 400);

  const noDate = await api('POST', '/api/expenses', { token: tokenA, body: { amount: 5 } });
  assert.equal(noDate.status, 400);

  const badDate = await api('POST', '/api/expenses', {
    token: tokenA,
    body: { expense_date: '2025-13-40', amount: 5 },
  });
  assert.equal(badDate.status, 400);
});

test('POST with out-of-tenant category_id -> 400', async () => {
  const r = await api('POST', '/api/expenses', {
    token: tokenB,
    body: { expense_date: '2025-04-01', amount: 10, category_id: categoryA },
  });
  assert.equal(r.status, 400);
});

test('full CRUD lifecycle for an expense', async () => {
  const created = await api('POST', '/api/expenses', {
    token: tokenA,
    body: { expense_date: '2025-05-02', amount: 50, vendor: 'Lifecycle' },
  });
  assert.equal(created.status, 201);
  const id = (created.body as { id: string }).id;

  const list = await api('GET', '/api/expenses', { token: tokenA });
  assert.equal(list.status, 200);
  assert.ok((list.body as { id: string }[]).some((e) => e.id === id));

  const got = await api('GET', `/api/expenses/${id}`, { token: tokenA });
  assert.equal(got.status, 200);

  const updated = await api('PUT', `/api/expenses/${id}`, {
    token: tokenA,
    body: { amount: 75.25, notes: 'updated' },
  });
  assert.equal(updated.status, 200);
  assert.equal((updated.body as { amount: string }).amount, '75.25');
  assert.equal((updated.body as { notes: string }).notes, 'updated');

  const del = await api('DELETE', `/api/expenses/${id}`, { token: tokenA });
  assert.equal(del.status, 204);

  const gone = await api('GET', `/api/expenses/${id}`, { token: tokenA });
  assert.equal(gone.status, 404);
});

test('unknown id -> 404 on GET/PUT/DELETE', async () => {
  const missing = '11111111-1111-1111-1111-111111111111';
  assert.equal((await api('GET', `/api/expenses/${missing}`, { token: tokenA })).status, 404);
  assert.equal(
    (await api('PUT', `/api/expenses/${missing}`, { token: tokenA, body: { amount: 1 } })).status,
    404,
  );
  assert.equal((await api('DELETE', `/api/expenses/${missing}`, { token: tokenA })).status, 404);
});

test('cross-tenant isolation: tenant B gets 404 on tenant A expense', async () => {
  const created = await api('POST', '/api/expenses', {
    token: tokenA,
    body: { expense_date: '2025-06-01', amount: 200, vendor: 'A-secret' },
  });
  const id = (created.body as { id: string }).id;

  assert.equal((await api('GET', `/api/expenses/${id}`, { token: tokenB })).status, 404);
  assert.equal(
    (await api('PUT', `/api/expenses/${id}`, { token: tokenB, body: { amount: 1 } })).status,
    404,
  );
  assert.equal((await api('DELETE', `/api/expenses/${id}`, { token: tokenB })).status, 404);

  const stillThere = await api('GET', `/api/expenses/${id}`, { token: tokenA });
  assert.equal(stillThere.status, 200);
  assert.equal((stillThere.body as { amount: string }).amount, '200.00');
});
