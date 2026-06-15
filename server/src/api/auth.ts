import { Router } from 'express';
import type { Pool } from 'pg';
import { getUserByEmail, createTenant, createUser } from '../db/repository.ts';
import { seedDefaultCategories } from '../db/seed.ts';
import { verifyPassword, hashPassword } from '../auth/password.ts';
import { signToken } from '../auth/token.ts';
import { validateRegistration } from './validate.ts';

export function authRouter(pool: Pool): Router {
  const router = Router();

  // POST /api/auth/register { businessName, email, password }
  // Creates a new business (tenant) + its owner user + default categories, then
  // returns a session token (auto-login). All-or-nothing via a transaction.
  router.post('/register', async (req, res, next) => {
    const result = validateRegistration(req.body);
    if (!result.ok) {
      res.status(400).json({ errors: result.errors });
      return;
    }
    const { businessName, email, password } = result.value;
    const client = await pool.connect();
    try {
      const existing = await getUserByEmail(client, email);
      if (existing) {
        res.status(409).json({ error: 'email is already registered' });
        return;
      }
      await client.query('BEGIN');
      const tenant = await createTenant(client, businessName);
      const passwordHash = await hashPassword(password);
      const user = await createUser(client, { tenantId: tenant.id, email, passwordHash });
      await seedDefaultCategories(client, tenant.id);
      await client.query('COMMIT');

      const token = signToken({ userId: user.id, tenantId: user.tenant_id });
      res.status(201).json({
        token,
        user: { id: user.id, email: user.email, role: user.role, tenant_id: user.tenant_id },
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      // Unique-violation race on email -> 409.
      if ((err as { code?: string }).code === '23505') {
        res.status(409).json({ error: 'email is already registered' });
        return;
      }
      next(err);
    } finally {
      client.release();
    }
  });

  // POST /api/auth/login { email, password } -> { token, user }
  router.post('/login', async (req, res, next) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = typeof body.email === 'string' ? body.email : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !password) {
      res.status(400).json({ error: 'email and password are required' });
      return;
    }
    try {
      const user = await getUserByEmail(pool, email);
      // Same response whether the email is unknown or the password is wrong.
      if (!user || !user.password_hash || !(await verifyPassword(password, user.password_hash))) {
        res.status(401).json({ error: 'invalid email or password' });
        return;
      }
      const token = signToken({ userId: user.id, tenantId: user.tenant_id });
      res.json({
        token,
        user: { id: user.id, email: user.email, role: user.role, tenant_id: user.tenant_id },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
