import { Router } from 'express';
import type { Pool } from 'pg';
import { tenantScope, CategoryNotInTenantError } from '../db/repository.ts';
import { validateNewExpense, validateExpensePatch, isUuid } from './validate.ts';

export function expensesRouter(pool: Pool): Router {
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
    try {
      const expenses = await tenantScope(pool, req.tenantId).listExpenses();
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

  return router;
}
