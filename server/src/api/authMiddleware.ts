// Derives tenant + user from a signed Bearer token. This replaces the interim
// X-Tenant-Id header seam: the tenant is now proven by authentication, not
// asserted by the caller.
import type { RequestHandler } from 'express';
import { verifyToken } from '../auth/token.ts';

export function authMiddleware(): RequestHandler {
  return (req, res, next) => {
    const header = req.header('Authorization') ?? '';
    const match = /^Bearer (.+)$/.exec(header);
    if (!match) {
      res.status(401).json({ error: 'authentication required' });
      return;
    }
    const claims = verifyToken(match[1]);
    if (!claims) {
      res.status(401).json({ error: 'invalid or expired token' });
      return;
    }
    req.tenantId = claims.tenantId;
    req.userId = claims.userId;
    next();
  };
}
