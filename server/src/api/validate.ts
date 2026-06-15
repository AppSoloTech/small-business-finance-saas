// Tiny hand-rolled validation for expense payloads. Keeps the dependency
// surface small; returns either a cleaned value or a list of error messages.
import type { NewExpense, ExpensePatch } from '../db/repository.ts';

export type Validated<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface RegistrationInput {
  businessName: string;
  email: string;
  password: string;
}

// Validates a public registration payload.
export function validateRegistration(body: unknown): Validated<RegistrationInput> {
  const errors: string[] = [];
  const b = (body ?? {}) as Record<string, unknown>;
  const businessName = typeof b.businessName === 'string' ? b.businessName.trim() : '';
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  const password = typeof b.password === 'string' ? b.password : '';

  if (!businessName) errors.push('businessName is required');
  if (!EMAIL_RE.test(email)) errors.push('a valid email is required');
  if (password.length < 8) errors.push('password must be at least 8 characters');

  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { businessName, email, password } };
}

// Parse a tax-year query value to an int in a sane range, or null if invalid.
export function parseTaxYear(v: unknown): number | null {
  if (typeof v !== 'string' || !/^\d{4}$/.test(v)) return null;
  const n = Number(v);
  return n >= 1900 && n <= 2999 ? n : null;
}

function isValidDate(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}

function parseAmount(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function optionalText(v: unknown, field: string, errors: string[]): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== 'string') {
    errors.push(`${field} must be a string`);
    return undefined;
  }
  return v;
}

function validateCategoryId(v: unknown, errors: string[]): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (!isUuid(v)) {
    errors.push('category_id must be a valid uuid');
    return undefined;
  }
  return v;
}

// Create requires expense_date + amount; other fields optional.
export function validateNewExpense(body: unknown): Validated<NewExpense> {
  const errors: string[] = [];
  const b = (body ?? {}) as Record<string, unknown>;

  if (!isValidDate(b.expense_date)) {
    errors.push('expense_date is required and must be a valid YYYY-MM-DD date');
  }
  const amount = parseAmount(b.amount);
  if (amount === null) errors.push('amount is required and must be a number >= 0');

  const category_id = validateCategoryId(b.category_id, errors);
  const vendor = optionalText(b.vendor, 'vendor', errors);
  const payment_method = optionalText(b.payment_method, 'payment_method', errors);
  const notes = optionalText(b.notes, 'notes', errors);

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      expense_date: b.expense_date as string,
      amount: amount as number,
      category_id,
      vendor,
      payment_method,
      notes,
    },
  };
}

// Update validates only provided fields, and requires at least one.
export function validateExpensePatch(body: unknown): Validated<ExpensePatch> {
  const errors: string[] = [];
  const b = (body ?? {}) as Record<string, unknown>;
  const patch: ExpensePatch = {};

  if ('expense_date' in b) {
    if (!isValidDate(b.expense_date)) errors.push('expense_date must be a valid YYYY-MM-DD date');
    else patch.expense_date = b.expense_date as string;
  }
  if ('amount' in b) {
    const amount = parseAmount(b.amount);
    if (amount === null) errors.push('amount must be a number >= 0');
    else patch.amount = amount;
  }
  if ('category_id' in b) {
    const category_id = validateCategoryId(b.category_id, errors);
    if (!errors.length) patch.category_id = category_id;
  }
  for (const field of ['vendor', 'payment_method', 'notes'] as const) {
    if (field in b) {
      const val = optionalText(b[field], field, errors);
      if (val !== undefined || b[field] === null) patch[field] = val ?? null;
    }
  }

  if (errors.length) return { ok: false, errors };
  if (Object.keys(patch).length === 0) {
    return { ok: false, errors: ['no updatable fields provided'] };
  }
  return { ok: true, value: patch };
}
