import express from 'express';
import { MulterError } from 'multer';
import type { Pool } from 'pg';
import { authRouter } from './api/auth.ts';
import { authMiddleware } from './api/authMiddleware.ts';
import { expensesRouter } from './api/expenses.ts';
import { categoriesRouter } from './api/categories.ts';
import { documentsRouter } from './api/documents.ts';
import { reportsRouter } from './api/reports.ts';
import { getStorageProvider, type StorageProvider } from './storage/index.ts';

// App factory so tests can inject a throwaway-DB pool and a temp-dir storage
// provider. index.ts wires the real .env pool and configured provider.
export function createApp(pool: Pool, provider: StorageProvider = getStorageProvider()): express.Express {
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

  // Login is public; everything else under /api requires a valid bearer token.
  app.use('/api/auth', authRouter(pool));
  app.use('/api', authMiddleware());
  app.use('/api/expenses', expensesRouter(pool, provider));
  app.use('/api/categories', categoriesRouter(pool));
  app.use('/api/documents', documentsRouter(pool, provider));
  app.use('/api/reports', reportsRouter(pool));

  // Malformed JSON and upload errors surface as 400 rather than 500.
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
      if (err instanceof MulterError) {
        res.status(400).json({ error: err.message });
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
