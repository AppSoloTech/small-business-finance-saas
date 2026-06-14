// Accountant-ready PDF report for a tax year, built with pdfkit. Renders a
// titled header, a simple expense table, and a totals line. Returns a Buffer.
import PDFDocument from 'pdfkit';
import type { ExpenseReportRow, ExpenseSummary } from '../db/repository.ts';

const COLUMNS: { label: string; width: number; align?: 'left' | 'right' }[] = [
  { label: 'Date', width: 70 },
  { label: 'Vendor', width: 110 },
  { label: 'Category', width: 110 },
  { label: 'Payment', width: 80 },
  { label: 'Amount', width: 80, align: 'right' },
];

export function expenseReportPdf(
  taxYear: number,
  rows: ExpenseReportRow[],
  summary: ExpenseSummary,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(18).text(`Expense Report — Tax Year ${taxYear}`, { align: 'left' });
    doc.moveDown(0.3);
    doc
      .fontSize(10)
      .fillColor('#555')
      .text(`${summary.count} expense(s) · Total ${summary.total}`);
    doc.moveDown(0.8).fillColor('#000');

    const startX = doc.x;
    let y = doc.y;

    const drawRow = (cells: string[], opts: { bold?: boolean } = {}) => {
      doc.font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
      let x = startX;
      COLUMNS.forEach((col, i) => {
        doc.text(cells[i] ?? '', x, y, { width: col.width, align: col.align ?? 'left' });
        x += col.width + 6;
      });
      y += 16;
      if (y > doc.page.height - 60) {
        doc.addPage();
        y = doc.y;
      }
    };

    drawRow(COLUMNS.map((c) => c.label), { bold: true });
    doc
      .moveTo(startX, y - 2)
      .lineTo(startX + COLUMNS.reduce((s, c) => s + c.width + 6, 0), y - 2)
      .stroke();

    for (const r of rows) {
      drawRow([
        r.expense_date,
        r.vendor ?? '',
        r.category_name ?? 'Uncategorized',
        r.payment_method ?? '',
        r.amount,
      ]);
    }

    drawRow(['', '', '', 'Total', summary.total], { bold: true });

    doc.end();
  });
}
