import { Router } from 'express';
import type { Pool } from 'pg';
import { tenantScope } from '../db/repository.ts';
import { parseTaxYear } from './validate.ts';
import { toCsv } from './csv.ts';
import { expenseReportPdf } from './pdf.ts';

const CSV_HEADERS = [
  'Date',
  'Vendor',
  'Category',
  'Payment Method',
  'Amount',
  'Tax Year',
  'Has Documentation',
  'Notes',
];

export function reportsRouter(pool: Pool): Router {
  const router = Router();

  // Grouped totals for a tax year.
  router.get('/summary', async (req, res, next) => {
    const taxYear = parseTaxYear(req.query.tax_year);
    if (taxYear === null) {
      res.status(400).json({ error: 'tax_year is required and must be a 4-digit year' });
      return;
    }
    try {
      const summary = await tenantScope(pool, req.tenantId).summary(taxYear);
      res.json(summary);
    } catch (err) {
      next(err);
    }
  });

  // CSV / PDF export, always scoped to a tax year.
  router.get('/export', async (req, res, next) => {
    const taxYear = parseTaxYear(req.query.tax_year);
    if (taxYear === null) {
      res.status(400).json({ error: 'tax_year is required and must be a 4-digit year' });
      return;
    }
    const format = String(req.query.format ?? '').toLowerCase();
    if (format !== 'csv' && format !== 'pdf') {
      res.status(400).json({ error: 'format must be csv or pdf' });
      return;
    }
    try {
      const repo = tenantScope(pool, req.tenantId);
      const rows = await repo.reportRows(taxYear);
      if (format === 'csv') {
        const csv = toCsv(
          CSV_HEADERS,
          rows.map((r) => [
            r.expense_date,
            r.vendor,
            r.category_name ?? 'Uncategorized',
            r.payment_method,
            r.amount,
            r.tax_year,
            r.has_documents ? 'yes' : 'no',
            r.notes,
          ]),
        );
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="expenses-${taxYear}.csv"`);
        res.send(csv);
        return;
      }
      const summary = await repo.summary(taxYear);
      const pdf = await expenseReportPdf(taxYear, rows, summary);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="expenses-${taxYear}.pdf"`);
      res.send(pdf);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
