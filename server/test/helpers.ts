// Shared test setup: create a tenant + login user, and obtain a session token
// through the real /api/auth/login path.
import type pg from 'pg';
import { createTenant, createUser } from '../src/db/repository.ts';
import { hashPassword } from '../src/auth/password.ts';

export interface TenantSession {
  tenantId: string;
  email: string;
  password: string;
}

export async function makeTenantUser(
  pool: pg.Pool,
  name: string,
  email: string,
  password = 'pw-secret-123',
): Promise<TenantSession> {
  const tenant = await createTenant(pool, name);
  const passwordHash = await hashPassword(password);
  await createUser(pool, { tenantId: tenant.id, email, passwordHash });
  return { tenantId: tenant.id, email, password };
}

export async function login(baseUrl: string, email: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (res.status !== 200) throw new Error(`login failed: ${res.status}`);
  return ((await res.json()) as { token: string }).token;
}
