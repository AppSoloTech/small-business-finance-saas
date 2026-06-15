import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from '../auth/AuthContext.tsx';
import { RegisterPage } from './RegisterPage.tsx';
import { api } from '../api/client.ts';

vi.mock('../api/client.ts', () => ({
  api: { register: vi.fn() },
  ApiError: class extends Error {},
}));

function renderRegister() {
  return render(
    <MemoryRouter initialEntries={['/register']}>
      <AuthProvider>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/" element={<div>Expenses Home</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('RegisterPage', () => {
  beforeEach(() => vi.clearAllMocks());

  test('registers a new business and navigates home', async () => {
    vi.mocked(api.register).mockResolvedValue({
      token: 'tok',
      user: { id: 'u1', email: 'founder@newbiz.test', role: 'owner', tenant_id: 't1' },
    });
    const user = userEvent.setup();
    renderRegister();

    await user.type(screen.getByLabelText('Business name'), 'New Biz LLC');
    await user.type(screen.getByLabelText('Email'), 'founder@newbiz.test');
    await user.type(screen.getByLabelText('Password'), 'supersecret');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(api.register).toHaveBeenCalledWith('New Biz LLC', 'founder@newbiz.test', 'supersecret');
    expect(await screen.findByText('Expenses Home')).toBeInTheDocument();
  });

  test('surfaces a duplicate-email error', async () => {
    vi.mocked(api.register).mockRejectedValue(new Error('email is already registered'));
    const user = userEvent.setup();
    renderRegister();

    await user.type(screen.getByLabelText('Business name'), 'Dupe Co');
    await user.type(screen.getByLabelText('Email'), 'taken@x.co');
    await user.type(screen.getByLabelText('Password'), 'supersecret');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/already registered/i);
  });
});
