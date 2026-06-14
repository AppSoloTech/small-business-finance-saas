import { useState, type FormEvent } from 'react';
import { api } from '../api/client.ts';
import type { ReportSummary } from '../api/types.ts';

export function ReportsPage() {
  const [taxYear, setTaxYear] = useState(String(new Date().getFullYear()));
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const run = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      setSummary(await api.getSummary(taxYear));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load report');
      setSummary(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section>
      <h2>Reports</h2>
      <form className="filters" onSubmit={run}>
        <label>
          Tax year
          <input
            type="text"
            value={taxYear}
            onChange={(e) => setTaxYear(e.target.value)}
            aria-label="Report tax year"
          />
        </label>
        <button type="submit" disabled={loading}>View summary</button>
        <button type="button" onClick={() => api.downloadReport(taxYear, 'csv')}>Download CSV</button>
        <button type="button" onClick={() => api.downloadReport(taxYear, 'pdf')}>Download PDF</button>
      </form>

      {error && <p className="error" role="alert">{error}</p>}

      {summary && (
        <div className="summary">
          <p>
            <strong>Tax year {summary.tax_year}</strong> — {summary.count} expense(s), total{' '}
            {summary.total}
          </p>
          <h3>By category</h3>
          <table>
            <thead><tr><th>Category</th><th>Count</th><th>Total</th></tr></thead>
            <tbody>
              {summary.by_category.map((c) => (
                <tr key={c.category_id ?? 'uncategorized'}>
                  <td>{c.category_name}</td><td>{c.count}</td><td>{c.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>By vendor</h3>
          <table>
            <thead><tr><th>Vendor</th><th>Count</th><th>Total</th></tr></thead>
            <tbody>
              {summary.by_vendor.map((v) => (
                <tr key={v.vendor}><td>{v.vendor}</td><td>{v.count}</td><td>{v.total}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
