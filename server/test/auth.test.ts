// Phase 5 auth verification: login success/failure and that the token gates and
// scopes access to tenant data.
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
import { createApp } from '../src/app.ts';
import { LocalStorageProvider } from '../src/storage/LocalStorageProvider.ts';
import { makeTenantUser, login } from './helpers.ts';

const TEST_DB = `${env.database}_test_auth`;
let pool: pg.Pool;
let server: Server;
let baseUrl: string;
let uploadDir: string;
let userA: { tenantId: string; email: string; password: string };
let userB: { tenantId: string; email: string; password: string };

async function withMaintenance(fn: (admin: pg.Pool) => Promise<void>): Promise<void> {
  const admin = new pg.Pool(dbConfig('postgres'));
  try {
    await fn(admin);
  } finally {
    await admin.end();
  }
}

async function loginRaw(email: string, password: string): Promise<Response> {
  return fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
}

async function registerRaw(body: unknown): Promise<Response> {
  return fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

before(async () => {
  await withMaintenance(async (admin) => {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${TEST_DB}`);
  });
  pool = new pg.Pool(dbConfig(TEST_DB));
  await migrateUp(pool);
  userA = await makeTenantUser(pool, 'Tenant A', 'a@example.com');
  userB = await makeTenantUser(pool, 'Tenant B', 'b@example.com');
  // Give A an expense so isolation has something to (not) leak.
  await tenantScope(pool, userA.tenantId).createExpense({ expense_date: '2025-01-01', amount: '42.00' });

  uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'smb-auth-'));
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

test('login with valid credentials returns a token', async () => {
  const res = await loginRaw(userA.email, userA.password);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { token: string; user: { email: string } };
  assert.ok(body.token && body.token.split('.').length === 3);
  assert.equal(body.user.email, userA.email);
});

test('login with wrong password -> 401', async () => {
  const res = await loginRaw(userA.email, 'wrong-password');
  assert.equal(res.status, 401);
});

test('login with unknown email -> 401', async () => {
  const res = await loginRaw('nobody@example.com', 'whatever');
  assert.equal(res.status, 401);
});

test('login missing fields -> 400', async () => {
  const res = await loginRaw('', '');
  assert.equal(res.status, 400);
});

test('protected route requires a token (401 without one)', async () => {
  const res = await fetch(`${baseUrl}/api/expenses`);
  assert.equal(res.status, 401);
});

test('register creates a new business + owner, seeds categories, and auto-logs in', async () => {
  const res = await registerRaw({
    businessName: 'New Biz LLC',
    email: 'founder@newbiz.test',
    password: 'supersecret',
  });
  assert.equal(res.status, 201);
  const body = (await res.json()) as { token: string; user: { email: string; tenant_id: string } };
  assert.ok(body.token);
  assert.equal(body.user.email, 'founder@newbiz.test');

  // The new tenant has the default categories seeded, visible via the token.
  const cats = await fetch(`${baseUrl}/api/categories`, {
    headers: { Authorization: `Bearer ${body.token}` },
  });
  assert.equal(cats.status, 200);
  assert.ok(((await cats.json()) as unknown[]).length > 0);

  // And the new credentials work for a normal login.
  const relogin = await loginRaw('founder@newbiz.test', 'supersecret');
  assert.equal(relogin.status, 200);
});

test('register rejects a duplicate email -> 409', async () => {
  const res = await registerRaw({
    businessName: 'Dupe Co',
    email: userA.email, // already exists from before()
    password: 'supersecret',
  });
  assert.equal(res.status, 409);
});

test('register validates input -> 400', async () => {
  assert.equal((await registerRaw({ businessName: '', email: 'x@y.co', password: 'supersecret' })).status, 400);
  assert.equal((await registerRaw({ businessName: 'X', email: 'not-an-email', password: 'supersecret' })).status, 400);
  assert.equal((await registerRaw({ businessName: 'X', email: 'a2@b.co', password: 'short' })).status, 400);
});

test("a token only sees its own tenant's data", async () => {
  const tokenB = await login(baseUrl, userB.email, userB.password);
  const res = await fetch(`${baseUrl}/api/expenses`, {
    headers: { Authorization: `Bearer ${tokenB}` },
  });
  assert.equal(res.status, 200);
  const rows = (await res.json()) as unknown[];
  assert.equal(rows.length, 0, "B must not see A's expense");
});
