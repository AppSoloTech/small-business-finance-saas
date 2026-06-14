import { Router } from 'express';
import multer from 'multer';
import type { Pool } from 'pg';
import { tenantScope, CategoryNotInTenantError } from '../db/repository.ts';
import type { StorageProvider } from '../storage/StorageProvider.ts';
import type { ExpenseFilters } from '../db/repository.ts';
import { validateNewExpense, validateExpensePatch, isUuid, parseTaxYear } from './validate.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB
});

export function expensesRouter(pool: Pool, provider: StorageProvider): Router {
  const router = Router();

  router.post('/', async (req, res, next) => {
    const result = validateNewExpense(req.body);
    if (!result.ok) {
      res.status(400).json({ errors: result.errors });
      return;
    }
    try {
      const expense = await tenantScope(pool, req.tenantId).createExpense(result.value);
      res.status(201).json(expense);
    } catch (err) {
      if (err instanceof CategoryNotInTenantError) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.get('/', async (req, res, next) => {
    const filters: ExpenseFilters = { missingDocs: req.query.missing_docs === 'true' };

    if (req.query.tax_year !== undefined) {
      const taxYear = parseTaxYear(req.query.tax_year);
      if (taxYear === null) {
        res.status(400).json({ error: 'tax_year must be a 4-digit year' });
        return;
      }
      filters.taxYear = taxYear;
    }
    if (req.query.category_id !== undefined) {
      if (!isUuid(req.query.category_id)) {
        res.status(400).json({ error: 'category_id must be a valid uuid' });
        return;
      }
      filters.categoryId = req.query.category_id;
    }
    if (typeof req.query.vendor === 'string' && req.query.vendor !== '') {
      filters.vendor = req.query.vendor;
    }

    try {
      const expenses = await tenantScope(pool, req.tenantId).listExpenses(filters);
      res.json(expenses);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: 'not found' });
      return;
    }
    try {
      const expense = await tenantScope(pool, req.tenantId).getExpense(req.params.id);
      if (!expense) {
        res.status(404).json({ error: 'not found' });
        return;
      }
      res.json(expense);
    } catch (err) {
      next(err);
    }
  });

  router.put('/:id', async (req, res, next) => {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: 'not found' });
      return;
    }
    const result = validateExpensePatch(req.body);
    if (!result.ok) {
      res.status(400).json({ errors: result.errors });
      return;
    }
    try {
      const updated = await tenantScope(pool, req.tenantId).updateExpense(
        req.params.id,
        result.value,
      );
      if (!updated) {
        res.status(404).json({ error: 'not found' });
        return;
      }
      res.json(updated);
    } catch (err) {
      if (err instanceof CategoryNotInTenantError) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: 'not found' });
      return;
    }
    try {
      const deleted = await tenantScope(pool, req.tenantId).deleteExpense(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'not found' });
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  // ---- Documents attached to an expense ----

  router.post('/:id/documents', upload.single('file'), async (req, res, next) => {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: 'not found' });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'file is required (multipart field "file")' });
      return;
    }
    try {
      // Store bytes via the provider seam, never the filesystem directly.
      const saved = await provider.save(file.buffer, {
        filename: file.originalname,
        mimetype: file.mimetype,
      });
      const doc = await tenantScope(pool, req.tenantId).addDocument(req.params.id, {
        storage_key: saved.key,
        filename: file.originalname,
        mimetype: file.mimetype,
        size_bytes: file.size,
      });
      if (!doc) {
        // Expense isn't in this tenant — don't leave an orphaned object behind.
        await provider.delete(saved.key);
        res.status(404).json({ error: 'not found' });
        return;
      }
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/documents', async (req, res, next) => {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: 'not found' });
      return;
    }
    try {
      const docs = await tenantScope(pool, req.tenantId).listDocuments(req.params.id);
      if (!docs) {
        res.status(404).json({ error: 'not found' });
        return;
      }
      res.json(docs);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
