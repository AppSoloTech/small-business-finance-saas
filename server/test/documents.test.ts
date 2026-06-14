// Phase 3 verification (updated for Phase 5 auth). Exercises the StorageProvider
// seam directly, then the document API end-to-end against a fresh DB and a
// temp-dir local provider, authenticating with bearer tokens.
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
import { createApp } from '../src/app.ts';
import { LocalStorageProvider } from '../src/storage/LocalStorageProvider.ts';
import { makeTenantUser, login } from './helpers.ts';

const TEST_DB = `${env.database}_test_docs`;
let pool: pg.Pool;
let server: Server;
let baseUrl: string;
let uploadDir: string;
let provider: LocalStorageProvider;
let tokenA: string;
let tokenB: string;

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

async function upload(
  apiPath: string,
  token: string,
  bytes: Buffer,
  filename: string,
  mimetype: string,
): Promise<ApiResponse> {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mimetype }), filename);
  const res = await fetch(`${baseUrl}${apiPath}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function createExpense(token: string): Promise<string> {
  const r = await api('POST', '/api/expenses', {
    token,
    body: { expense_date: '2025-04-01', amount: 10 },
  });
  return (r.body as { id: string }).id;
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

  uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'smb-uploads-'));
  provider = new LocalStorageProvider(uploadDir);
  server = createServer(createApp(pool, provider));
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

test('StorageProvider stores and retrieves a file by key', async () => {
  const bytes = Buffer.from('hello receipt');
  const { key } = await provider.save(bytes, { filename: 'r.txt', mimetype: 'text/plain' });
  assert.ok(typeof key === 'string' && key.length > 0);
  assert.equal(await provider.exists(key), true);
  assert.deepEqual(await provider.get(key), bytes);
  assert.ok(typeof provider.getUrl(key) === 'string');
  await provider.delete(key);
  assert.equal(await provider.exists(key), false);
});

test('documents table stores key + metadata, never bytes', async () => {
  const cols = await pool.query<{ column_name: string; data_type: string }>(
    `SELECT column_name, data_type FROM information_schema.columns
     WHERE table_name = 'documents'`,
  );
  const names = cols.rows.map((c) => c.column_name);
  for (const c of ['storage_key', 'filename', 'mimetype', 'size_bytes', 'uploaded_at']) {
    assert.ok(names.includes(c), `documents should have column ${c}`);
  }
  assert.ok(
    cols.rows.every((c) => !['bytea', 'oid'].includes(c.data_type)),
    'documents must not store file bytes',
  );
});

test('upload -> document row persists key + metadata; bytes retrievable by key', async () => {
  const expenseId = await createExpense(tokenA);
  const bytes = Buffer.from('PDF-ish receipt bytes');
  const created = await upload(
    `/api/expenses/${expenseId}/documents`,
    tokenA,
    bytes,
    'receipt.pdf',
    'application/pdf',
  );
  assert.equal(created.status, 201);
  const doc = created.body as Record<string, unknown>;
  assert.ok(doc.storage_key);
  assert.equal(doc.filename, 'receipt.pdf');
  assert.equal(doc.mimetype, 'application/pdf');
  assert.equal(Number(doc.size_bytes), bytes.length);

  const res = await fetch(`${baseUrl}/api/documents/${doc.id}`, {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes);

  assert.equal(await provider.exists(doc.storage_key as string), true);
});

test('POST documents with no file -> 400', async () => {
  const expenseId = await createExpense(tokenA);
  const r = await api('POST', `/api/expenses/${expenseId}/documents`, { token: tokenA });
  assert.equal(r.status, 400);
});

test('missing_documentation flag flips after upload; ?missing_docs=true filters', async () => {
  const withoutDoc = await createExpense(tokenA);
  const withDoc = await createExpense(tokenA);

  const before = await api('GET', `/api/expenses/${withDoc}`, { token: tokenA });
  assert.equal((before.body as { missing_documentation: boolean }).missing_documentation, true);
  assert.equal((before.body as { has_documents: boolean }).has_documents, false);

  await upload(`/api/expenses/${withDoc}/documents`, tokenA, Buffer.from('x'), 'a.txt', 'text/plain');

  const after = await api('GET', `/api/expenses/${withDoc}`, { token: tokenA });
  assert.equal((after.body as { has_documents: boolean }).has_documents, true);
  assert.equal((after.body as { missing_documentation: boolean }).missing_documentation, false);

  const flagged = await api('GET', '/api/expenses?missing_docs=true', { token: tokenA });
  const ids = (flagged.body as { id: string }[]).map((e) => e.id);
  assert.ok(ids.includes(withoutDoc), 'expense without docs should be flagged');
  assert.ok(!ids.includes(withDoc), 'expense with a doc should not be flagged');
});

test('cross-tenant isolation on documents', async () => {
  const expenseId = await createExpense(tokenA);
  const created = await upload(
    `/api/expenses/${expenseId}/documents`,
    tokenA,
    Buffer.from('secret'),
    's.txt',
    'text/plain',
  );
  const docId = (created.body as { id: string }).id;

  const getByB = await fetch(`${baseUrl}/api/documents/${docId}`, {
    headers: { Authorization: `Bearer ${tokenB}` },
  });
  assert.equal(getByB.status, 404);
  assert.equal((await api('DELETE', `/api/documents/${docId}`, { token: tokenB })).status, 404);
  assert.equal(
    (await api('GET', `/api/expenses/${expenseId}/documents`, { token: tokenB })).status,
    404,
  );

  const uploadByB = await upload(
    `/api/expenses/${expenseId}/documents`,
    tokenB,
    Buffer.from('intrusion'),
    'x.txt',
    'text/plain',
  );
  assert.equal(uploadByB.status, 404);
});

test('DELETE document removes row and stored object', async () => {
  const expenseId = await createExpense(tokenA);
  const created = await upload(
    `/api/expenses/${expenseId}/documents`,
    tokenA,
    Buffer.from('bye'),
    'b.txt',
    'text/plain',
  );
  const doc = created.body as { id: string; storage_key: string };
  assert.equal(await provider.exists(doc.storage_key), true);

  const del = await api('DELETE', `/api/documents/${doc.id}`, { token: tokenA });
  assert.equal(del.status, 204);
  assert.equal(await provider.exists(doc.storage_key), false);
  assert.equal((await api('GET', `/api/documents/${doc.id}`, { token: tokenA })).status, 404);
});
