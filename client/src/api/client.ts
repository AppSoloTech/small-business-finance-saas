// Thin API client. Attaches the bearer token to every request and centralizes
// error handling. On a 401 it clears the session so the app redirects to login.
import { getToken, clearSession } from '../auth/tokenStore.ts';
import type {
  AuthUser,
  Category,
  DocumentRef,
  Expense,
  ExpenseFilters,
  ExpenseInput,
  ReportSummary,
} from './types.ts';

const BASE = (import.meta.env.VITE_API_URL ?? '') + '/api';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  opts: { method?: string; json?: unknown; body?: BodyInit } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  let body = opts.body;
  if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.json);
  }
  const res = await fetch(`${BASE}${path}`, { method: opts.method ?? 'GET', headers, body });
  if (res.status === 401) {
    clearSession();
    throw new ApiError(401, 'session expired');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const msg = data.error ?? (Array.isArray(data.errors) ? data.errors.join(', ') : res.statusText);
    throw new ApiError(res.status, String(msg));
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  async login(email: string, password: string): Promise<{ token: string; user: AuthUser }> {
    return request('/auth/login', { method: 'POST', json: { email, password } });
  },

  async register(
    businessName: string,
    email: string,
    password: string,
  ): Promise<{ token: string; user: AuthUser }> {
    return request('/auth/register', { method: 'POST', json: { businessName, email, password } });
  },

  listCategories(): Promise<Category[]> {
    return request('/categories');
  },

  listExpenses(filters: ExpenseFilters = {}): Promise<Expense[]> {
    const qs = new URLSearchParams();
    if (filters.tax_year) qs.set('tax_year', filters.tax_year);
    if (filters.category_id) qs.set('category_id', filters.category_id);
    if (filters.vendor) qs.set('vendor', filters.vendor);
    if (filters.missing_docs) qs.set('missing_docs', 'true');
    const q = qs.toString();
    return request(`/expenses${q ? `?${q}` : ''}`);
  },

  createExpense(input: ExpenseInput): Promise<Expense> {
    return request('/expenses', { method: 'POST', json: input });
  },

  updateExpense(id: string, patch: Partial<ExpenseInput>): Promise<Expense> {
    return request(`/expenses/${id}`, { method: 'PUT', json: patch });
  },

  deleteExpense(id: string): Promise<void> {
    return request(`/expenses/${id}`, { method: 'DELETE' });
  },

  listDocuments(expenseId: string): Promise<DocumentRef[]> {
    return request(`/expenses/${expenseId}/documents`);
  },

  uploadDocument(expenseId: string, file: File): Promise<DocumentRef> {
    const form = new FormData();
    form.append('file', file);
    return request(`/expenses/${expenseId}/documents`, { method: 'POST', body: form });
  },

  deleteDocument(id: string): Promise<void> {
    return request(`/documents/${id}`, { method: 'DELETE' });
  },

  getSummary(taxYear: string): Promise<ReportSummary> {
    return request(`/reports/summary?tax_year=${taxYear}`);
  },

  // Fetch the export with auth, then trigger a browser download.
  async downloadReport(taxYear: string, format: 'csv' | 'pdf'): Promise<void> {
    const token = getToken();
    const res = await fetch(`${BASE}/reports/export?tax_year=${taxYear}&format=${format}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new ApiError(res.status, 'export failed');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expenses-${taxYear}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
