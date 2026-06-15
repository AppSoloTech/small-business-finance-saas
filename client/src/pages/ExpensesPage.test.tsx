import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExpensesPage } from './ExpensesPage.tsx';
import { api } from '../api/client.ts';
import type { Category, Expense } from '../api/types.ts';

vi.mock('../api/client.ts', () => ({
  api: {
    listCategories: vi.fn(),
    listExpenses: vi.fn(),
    createExpense: vi.fn(),
    updateExpense: vi.fn(),
    deleteExpense: vi.fn(),
  },
  ApiError: class extends Error {},
}));

const categories: Category[] = [{ id: 'c1', name: 'Meals', is_default: true }];

function expense(over: Partial<Expense> = {}): Expense {
  return {
    id: 'e1',
    category_id: 'c1',
    expense_date: '2025-03-01',
    amount: '100.00',
    vendor: 'Cafe',
    payment_method: null,
    notes: null,
    tax_year: 2025,
    has_documents: false,
    missing_documentation: true,
    ...over,
  };
}

describe('ExpensesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listCategories).mockResolvedValue(categories);
  });

  test('lists expenses with a missing-documentation indicator', async () => {
    vi.mocked(api.listExpenses).mockResolvedValue([expense()]);
    render(<ExpensesPage />);

    const row = await screen.findByText('Cafe');
    expect(row).toBeInTheDocument();
    expect(screen.getByText('Missing')).toBeInTheDocument();
  });

  test('creates an expense and refreshes the list', async () => {
    vi.mocked(api.listExpenses)
      .mockResolvedValueOnce([]) // initial empty
      .mockResolvedValueOnce([expense({ vendor: 'New Vendor' })]); // after create
    vi.mocked(api.createExpense).mockResolvedValue(expense({ vendor: 'New Vendor' }));

    const user = userEvent.setup();
    render(<ExpensesPage />);

    expect(await screen.findByText('No expenses found')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /new expense/i }));
    await user.type(screen.getByLabelText('Date'), '2025-03-01');
    await user.type(screen.getByLabelText('Amount'), '100');
    await user.type(screen.getByLabelText('Vendor'), 'New Vendor');
    await user.click(screen.getByRole('button', { name: /add expense/i }));

    expect(api.createExpense).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('New Vendor')).toBeInTheDocument();
  });

  test('filters by missing documentation', async () => {
    vi.mocked(api.listExpenses).mockResolvedValue([expense()]);
    const user = userEvent.setup();
    render(<ExpensesPage />);
    await screen.findByText('Cafe');

    await user.click(screen.getByRole('checkbox'));

    // Last call should include the missing_docs filter.
    const lastCall = vi.mocked(api.listExpenses).mock.calls.at(-1);
    expect(lastCall?.[0]).toMatchObject({ missing_docs: true });
  });
});
