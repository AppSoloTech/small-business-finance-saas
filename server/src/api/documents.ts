import { Router } from 'express';
import type { Pool } from 'pg';
import { tenantScope } from '../db/repository.ts';
import type { StorageProvider } from '../storage/StorageProvider.ts';
import { isUuid } from './validate.ts';

export function documentsRouter(pool: Pool, provider: StorageProvider): Router {
  const router = Router();

  // Retrieve the file bytes through the provider (clients use this, not getUrl).
  router.get('/:id', async (req, res, next) => {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: 'not found' });
      return;
    }
    try {
      const doc = await tenantScope(pool, req.tenantId).getDocument(req.params.id);
      if (!doc) {
        res.status(404).json({ error: 'not found' });
        return;
      }
      const bytes = await provider.get(doc.storage_key);
      res.setHeader('Content-Type', doc.mimetype);
      res.setHeader('Content-Disposition', `attachment; filename="${doc.filename}"`);
      res.send(bytes);
    } catch (err) {
      next(err);
    }
  });

  // Remove the row and the stored object.
  router.delete('/:id', async (req, res, next) => {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: 'not found' });
      return;
    }
    try {
      const doc = await tenantScope(pool, req.tenantId).deleteDocument(req.params.id);
      if (!doc) {
        res.status(404).json({ error: 'not found' });
        return;
      }
      await provider.delete(doc.storage_key);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
