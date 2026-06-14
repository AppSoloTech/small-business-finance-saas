// Interim tenant resolution: read X-Tenant-Id, validate it's a known tenant,
// and attach it to the request. This is the seam the Phase 5 auth layer will
// replace (deriving the tenant from the authenticated session instead of a
// header) without touching the route handlers.
import type { Pool } from 'pg';
import type { RequestHandler } from 'express';
import { isUuid } from './validate.ts';

export function tenantContext(pool: Pool): RequestHandler {
  return async (req, res, next) => {
    const header = req.header('X-Tenant-Id');
    if (!header) {
      res.status(400).json({ error: 'X-Tenant-Id header is required' });
      return;
    }
    if (!isUuid(header)) {
      res.status(400).json({ error: 'X-Tenant-Id must be a valid uuid' });
      return;
    }
    try {
      const r = await pool.query('SELECT 1 FROM tenants WHERE id = $1', [header]);
      if (r.rowCount === 0) {
        res.status(404).json({ error: 'unknown tenant' });
        return;
      }
      req.tenantId = header;
      next();
    } catch (err) {
      next(err);
    }
  };
}
