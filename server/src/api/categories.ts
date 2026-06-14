import { Router } from 'express';
import type { Pool } from 'pg';
import { tenantScope } from '../db/repository.ts';

// Phase 2: list only. Category create/edit/delete arrives with the UI later.
export function categoriesRouter(pool: Pool): Router {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      const categories = await tenantScope(pool, req.tenantId).listCategories();
      res.json(categories);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
