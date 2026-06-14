import { useState, type FormEvent } from 'react';
import type { Category, Expense, ExpenseInput } from '../api/types.ts';

interface Props {
  categories: Category[];
  initial?: Expense;
  onSubmit: (input: ExpenseInput) => Promise<void>;
  onCancel?: () => void;
}

export function ExpenseForm({ categories, initial, onSubmit, onCancel }: Props) {
  const [expenseDate, setExpenseDate] = useState(initial?.expense_date ?? '');
  const [amount, setAmount] = useState(initial?.amount ?? '');
  const [vendor, setVendor] = useState(initial?.vendor ?? '');
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? '');
  const [paymentMethod, setPaymentMethod] = useState(initial?.payment_method ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await onSubmit({
        expense_date: expenseDate,
        amount: Number(amount),
        category_id: categoryId || null,
        vendor: vendor || null,
        payment_method: paymentMethod || null,
        notes: notes || null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save expense');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="expense-form" onSubmit={submit}>
      <label>
        Date
        <input type="date" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} aria-label="Date" required />
      </label>
      <label>
        Amount
        <input type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount" required />
      </label>
      <label>
        Vendor
        <input type="text" value={vendor} onChange={(e) => setVendor(e.target.value)} aria-label="Vendor" />
      </label>
      <label>
        Category
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Category">
          <option value="">Uncategorized</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </label>
      <label>
        Payment method
        <input type="text" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} aria-label="Payment method" />
      </label>
      <label>
        Notes
        <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Notes" />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" disabled={busy}>{initial ? 'Save changes' : 'Add expense'}</button>
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}
