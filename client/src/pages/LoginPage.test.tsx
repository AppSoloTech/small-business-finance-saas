import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from '../auth/AuthContext.tsx';
import { LoginPage } from './LoginPage.tsx';
import { api } from '../api/client.ts';

vi.mock('../api/client.ts', () => ({
  api: { login: vi.fn() },
  ApiError: class extends Error {},
}));

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<div>Expenses Home</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('LoginPage', () => {
  beforeEach(() => vi.clearAllMocks());

  test('logs in and navigates home on success', async () => {
    vi.mocked(api.login).mockResolvedValue({
      token: 'tok',
      user: { id: 'u1', email: 'a@example.com', role: 'owner', tenant_id: 't1' },
    });
    const user = userEvent.setup();
    renderLogin();

    await user.type(screen.getByLabelText('Email'), 'a@example.com');
    await user.type(screen.getByLabelText('Password'), 'secret');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(api.login).toHaveBeenCalledWith('a@example.com', 'secret');
    expect(await screen.findByText('Expenses Home')).toBeInTheDocument();
  });

  test('shows an error on bad credentials', async () => {
    vi.mocked(api.login).mockRejectedValue(new Error('nope'));
    const user = userEvent.setup();
    renderLogin();

    await user.type(screen.getByLabelText('Email'), 'a@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid email or password/i);
  });
});
