import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.ts';
import type { Category, Expense, ExpenseFilters, ExpenseInput } from '../api/types.ts';
import { ExpenseForm } from '../components/ExpenseForm.tsx';
import { DocumentManager } from '../components/DocumentManager.tsx';

export function ExpensesPage() {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [filters, setFilters] = useState<ExpenseFilters>({});
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [openDocs, setOpenDocs] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setExpenses(await api.listExpenses(filters));
    } catch {
      setError('Could not load expenses');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    api.listCategories().then(setCategories).catch(() => undefined);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const catName = (id: string | null) =>
    id ? (categories.find((c) => c.id === id)?.name ?? 'Uncategorized') : 'Uncategorized';

  const create = async (input: ExpenseInput) => {
    await api.createExpense(input);
    setShowForm(false);
    await load();
  };
  const update = async (input: ExpenseInput) => {
    if (!editing) return;
    await api.updateExpense(editing.id, input);
    setEditing(null);
    await load();
  };
  const remove = async (id: string) => {
    await api.deleteExpense(id);
    await load();
  };

  return (
    <section>
      <div className="page-head">
        <h2>Expenses</h2>
        <button type="button" onClick={() => { setShowForm((s) => !s); setEditing(null); }}>
          {showForm ? 'Close' : 'New expense'}
        </button>
      </div>

      <div className="filters">
        <input
          type="text"
          placeholder="Tax year"
          aria-label="Filter tax year"
          value={filters.tax_year ?? ''}
          onChange={(e) => setFilters((f) => ({ ...f, tax_year: e.target.value || undefined }))}
        />
        <input
          type="text"
          placeholder="Vendor"
          aria-label="Filter vendor"
          value={filters.vendor ?? ''}
          onChange={(e) => setFilters((f) => ({ ...f, vendor: e.target.value || undefined }))}
        />
        <select
          aria-label="Filter category"
          value={filters.category_id ?? ''}
          onChange={(e) => setFilters((f) => ({ ...f, category_id: e.target.value || undefined }))}
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={!!filters.missing_docs}
            onChange={(e) => setFilters((f) => ({ ...f, missing_docs: e.target.checked || undefined }))}
          />
          Missing documentation only
        </label>
      </div>

      {showForm && <ExpenseForm categories={categories} onSubmit={create} onCancel={() => setShowForm(false)} />}

      {error && <p className="error" role="alert">{error}</p>}
      {loading ? (
        <p>Loading…</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Date</th><th>Vendor</th><th>Category</th><th>Amount</th><th>Docs</th><th></th>
            </tr>
          </thead>
          <tbody>
            {expenses.map((e) => (
              <ExpenseRow
                key={e.id}
                expense={e}
                categoryName={catName(e.category_id)}
                isEditing={editing?.id === e.id}
                categories={categories}
                docsOpen={openDocs === e.id}
                onEdit={() => { setEditing(e); setShowForm(false); }}
                onCancelEdit={() => setEditing(null)}
                onSave={update}
                onDelete={() => remove(e.id)}
                onToggleDocs={() => setOpenDocs((id) => (id === e.id ? null : e.id))}
                onDocsChange={load}
              />
            ))}
            {expenses.length === 0 && (
              <tr><td colSpan={6} className="muted">No expenses found</td></tr>
            )}
          </tbody>
        </table>
      )}
    </section>
  );
}

interface RowProps {
  expense: Expense;
  categoryName: string;
  categories: Category[];
  isEditing: boolean;
  docsOpen: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onSave: (input: ExpenseInput) => Promise<void>;
  onDelete: () => void;
  onToggleDocs: () => void;
  onDocsChange: () => void;
}

function ExpenseRow(props: RowProps) {
  const { expense: e } = props;
  if (props.isEditing) {
    return (
      <tr>
        <td colSpan={6}>
          <ExpenseForm
            categories={props.categories}
            initial={e}
            onSubmit={props.onSave}
            onCancel={props.onCancelEdit}
          />
        </td>
      </tr>
    );
  }
  return (
    <>
      <tr>
        <td>{e.expense_date}</td>
        <td>{e.vendor ?? '—'}</td>
        <td>{props.categoryName}</td>
        <td>{e.amount}</td>
        <td>
          {e.missing_documentation ? (
            <span className="badge badge-warn" title="No documentation">Missing</span>
          ) : (
            <span className="badge badge-ok">✓</span>
          )}
        </td>
        <td className="row-actions">
          <button type="button" onClick={props.onToggleDocs}>Docs</button>
          <button type="button" onClick={props.onEdit}>Edit</button>
          <button type="button" onClick={props.onDelete} aria-label={`Delete expense ${e.id}`}>Delete</button>
        </td>
      </tr>
      {props.docsOpen && (
        <tr>
          <td colSpan={6}>
            <DocumentManager expenseId={e.id} onChange={props.onDocsChange} />
          </td>
        </tr>
      )}
    </>
  );
}
