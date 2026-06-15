import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ReportsPage } from './ReportsPage.tsx';
import { api } from '../api/client.ts';

vi.mock('../api/client.ts', () => ({
  api: { getSummary: vi.fn(), downloadReport: vi.fn() },
  ApiError: class extends Error {},
}));

describe('ReportsPage', () => {
  beforeEach(() => vi.clearAllMocks());

  test('shows the tax-year summary grouped by category', async () => {
    vi.mocked(api.getSummary).mockResolvedValue({
      tax_year: 2025,
      total: '470.00',
      count: 4,
      by_category: [{ category_id: 'c1', category_name: 'Meals', total: '150.00', count: 2 }],
      by_vendor: [{ vendor: 'Cafe', total: '150.00', count: 2 }],
    });
    const user = userEvent.setup();
    render(<ReportsPage />);

    await user.clear(screen.getByLabelText('Report tax year'));
    await user.type(screen.getByLabelText('Report tax year'), '2025');
    await user.click(screen.getByRole('button', { name: /view summary/i }));

    expect(api.getSummary).toHaveBeenCalledWith('2025');
    expect(await screen.findByText(/4 expense\(s\), total 470\.00/)).toBeInTheDocument();
    expect(screen.getByText('Meals')).toBeInTheDocument();
  });

  test('triggers a CSV download', async () => {
    vi.mocked(api.downloadReport).mockResolvedValue();
    const user = userEvent.setup();
    render(<ReportsPage />);

    await user.click(screen.getByRole('button', { name: /download csv/i }));
    expect(api.downloadReport).toHaveBeenCalledWith(expect.any(String), 'csv');
  });
});
