import express from 'express';
import type { Pool } from 'pg';
import { tenantContext } from './api/tenantContext.ts';
import { expensesRouter } from './api/expenses.ts';
import { categoriesRouter } from './api/categories.ts';

// App factory so tests can inject a throwaway-DB pool. index.ts wires the real
// .env pool.
export function createApp(pool: Pool): express.Express {
  const app = express();
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/health/db', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ db: 'ok' });
    } catch {
      res.status(500).json({ db: 'error' });
    }
  });

  // Everything under /api is tenant-scoped via the X-Tenant-Id header.
  app.use('/api', tenantContext(pool));
  app.use('/api/expenses', expensesRouter(pool));
  app.use('/api/categories', categoriesRouter(pool));

  // Malformed JSON bodies surface as 400 rather than 500.
  app.use(
    (
      err: Error & { status?: number; type?: string },
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      if (err.type === 'entity.parse.failed' || err.status === 400) {
        res.status(400).json({ error: 'invalid request body' });
        return;
      }
      res.status(500).json({ error: 'internal server error' });
    },
  );

  return app;
}
