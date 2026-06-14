import { Router } from 'express';
import type { Pool } from 'pg';
import { getUserByEmail } from '../db/repository.ts';
import { verifyPassword } from '../auth/password.ts';
import { signToken } from '../auth/token.ts';

export function authRouter(pool: Pool): Router {
  const router = Router();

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
