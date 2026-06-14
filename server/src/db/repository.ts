// Tenant-scoped data access. This is the per-tenant isolation seam: domain code
// must go through tenantScope(tenantId), and every query here filters by that
// tenant_id. There is no method that returns another tenant's rows. (The .env
// role is the postgres superuser, which bypasses RLS, so isolation is enforced
// here in the access layer rather than via row-level security.)
import type { Pool, PoolClient } from 'pg';

type Db = Pool | PoolClient;

export interface Tenant {
  id: string;
  name: string;
  created_at: Date;
}

export interface User {
  id: string;
  tenant_id: string;
  email: string;
  password_hash: string | null;
  role: string;
  created_at: Date;
}

export interface Category {
  id: string;
  tenant_id: string;
  name: string;
  is_default: boolean;
  created_at: Date;
}

export interface Expense {
  id: string;
  tenant_id: string;
  category_id: string | null;
  expense_date: string;
  amount: string;
  vendor: string | null;
  payment_method: string | null;
  notes: string | null;
  tax_year: number;
  created_at: Date;
  updated_at: Date;
}

// Expense plus computed documentation flags (set on every expense response).
export interface ExpenseWithFlags extends Expense {
  has_documents: boolean;
  missing_documentation: boolean;
}

export interface Document {
  id: string;
  tenant_id: string;
  expense_id: string;
  storage_key: string;
  filename: string;
  mimetype: string;
  size_bytes: string;
  uploaded_at: Date;
}

export interface NewDocument {
  storage_key: string;
  filename: string;
  mimetype: string;
  size_bytes: number;
}

export interface NewExpense {
  expense_date: string;
  amount: number | string;
  category_id?: string | null;
  vendor?: string | null;
  payment_method?: string | null;
  notes?: string | null;
}

// Combinable expense filters (all optional, AND-ed together).
export interface ExpenseFilters {
  missingDocs?: boolean;
  taxYear?: number;
  categoryId?: string;
  vendor?: string;
}

// One row of the accountant-ready export, with the category name resolved.
export interface ExpenseReportRow {
  id: string;
  expense_date: string;
  vendor: string | null;
  category_name: string | null;
  payment_method: string | null;
  amount: string;
  tax_year: number;
  notes: string | null;
  has_documents: boolean;
}

export interface CategorySummary {
  category_id: string | null;
  category_name: string;
  total: string;
  count: number;
}

export interface VendorSummary {
  vendor: string;
  total: string;
  count: number;
}

export interface ExpenseSummary {
  tax_year: number;
  total: string;
  count: number;
  by_category: CategorySummary[];
  by_vendor: VendorSummary[];
}

// Partial update: only the provided fields are changed. category_id can be set
// to null to clear an assignment.
export interface ExpensePatch {
  expense_date?: string;
  amount?: number | string;
  category_id?: string | null;
  vendor?: string | null;
  payment_method?: string | null;
  notes?: string | null;
}

// Thrown when a caller tries to assign a category that isn't in their tenant.
// Routes map this to HTTP 400.
export class CategoryNotInTenantError extends Error {
  constructor() {
    super('category_id does not belong to this tenant');
    this.name = 'CategoryNotInTenantError';
  }
}

const UPDATABLE_COLUMNS = [
  'expense_date',
  'amount',
  'category_id',
  'vendor',
  'payment_method',
  'notes',
] as const;

// Tenants are the isolation root, so creation lives outside any single scope.
export async function createTenant(db: Db, name: string): Promise<Tenant> {
  const r = await db.query<Tenant>('INSERT INTO tenants(name) VALUES ($1) RETURNING *', [name]);
  return r.rows[0];
}

export async function getTenantByName(db: Db, name: string): Promise<Tenant | undefined> {
  const r = await db.query<Tenant>('SELECT * FROM tenants WHERE name = $1', [name]);
  return r.rows[0];
}

// Users are looked up before a tenant context exists (login), so these live
// outside tenantScope.
export async function createUser(
  db: Db,
  input: { tenantId: string; email: string; passwordHash: string; role?: string },
): Promise<User> {
  const r = await db.query<User>(
    `INSERT INTO users(tenant_id, email, password_hash, role)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [input.tenantId, input.email, input.passwordHash, input.role ?? 'owner'],
  );
  return r.rows[0];
}

export async function getUserByEmail(db: Db, email: string): Promise<User | undefined> {
  const r = await db.query<User>('SELECT * FROM users WHERE email = $1', [email]);
  return r.rows[0];
}

export function tenantScope(db: Db, tenantId: string) {
  return {
    async listCategories(): Promise<Category[]> {
      const r = await db.query<Category>(
        'SELECT * FROM categories WHERE tenant_id = $1 ORDER BY name',
        [tenantId],
      );
      return r.rows;
    },

    async createCategory(name: string, isDefault = false): Promise<Category> {
      const r = await db.query<Category>(
        'INSERT INTO categories(tenant_id, name, is_default) VALUES ($1, $2, $3) RETURNING *',
        [tenantId, name, isDefault],
      );
      return r.rows[0];
    },

    async listExpenses(opts: ExpenseFilters = {}): Promise<ExpenseWithFlags[]> {
      const where = ['e.tenant_id = $1'];
      const values: unknown[] = [tenantId];
      if (opts.missingDocs) where.push(`NOT ${DOC_EXISTS}`);
      if (opts.taxYear !== undefined) {
        values.push(opts.taxYear);
        where.push(`e.tax_year = $${values.length}`);
      }
      if (opts.categoryId !== undefined) {
        values.push(opts.categoryId);
        where.push(`e.category_id = $${values.length}`);
      }
      if (opts.vendor !== undefined) {
        values.push(`%${opts.vendor}%`);
        where.push(`e.vendor ILIKE $${values.length}`);
      }
      const r = await db.query(
        `SELECT e.*, ${DOC_EXISTS} AS has_documents
           FROM expenses e
          WHERE ${where.join(' AND ')}
          ORDER BY e.expense_date DESC, e.created_at DESC`,
        values,
      );
      return r.rows.map(withFlags);
    },

    // Expenses for a tax year with category name resolved, for CSV/PDF export.
    async reportRows(taxYear: number): Promise<ExpenseReportRow[]> {
      const r = await db.query<ExpenseReportRow>(
        `SELECT e.id, e.expense_date, e.vendor, c.name AS category_name,
                e.payment_method, e.amount, e.tax_year, e.notes,
                ${DOC_EXISTS} AS has_documents
           FROM expenses e
           LEFT JOIN categories c ON c.id = e.category_id AND c.tenant_id = e.tenant_id
          WHERE e.tenant_id = $1 AND e.tax_year = $2
          ORDER BY e.expense_date, e.created_at`,
        [tenantId, taxYear],
      );
      return r.rows;
    },

    // Grouped totals for a tax year (by category and by vendor) + grand total.
    async summary(taxYear: number): Promise<ExpenseSummary> {
      const byCategory = await db.query<CategorySummary>(
        `SELECT e.category_id,
                COALESCE(c.name, 'Uncategorized') AS category_name,
                COALESCE(SUM(e.amount), 0)::text AS total,
                COUNT(*)::int AS count
           FROM expenses e
           LEFT JOIN categories c ON c.id = e.category_id AND c.tenant_id = e.tenant_id
          WHERE e.tenant_id = $1 AND e.tax_year = $2
          GROUP BY e.category_id, c.name
          ORDER BY SUM(e.amount) DESC NULLS LAST`,
        [tenantId, taxYear],
      );
      const byVendor = await db.query<VendorSummary>(
        `SELECT COALESCE(NULLIF(e.vendor, ''), 'Unknown') AS vendor,
                COALESCE(SUM(e.amount), 0)::text AS total,
                COUNT(*)::int AS count
           FROM expenses e
          WHERE e.tenant_id = $1 AND e.tax_year = $2
          GROUP BY COALESCE(NULLIF(e.vendor, ''), 'Unknown')
          ORDER BY SUM(e.amount) DESC NULLS LAST`,
        [tenantId, taxYear],
      );
      const grand = await db.query<{ total: string; count: number }>(
        `SELECT COALESCE(SUM(amount), 0)::text AS total, COUNT(*)::int AS count
           FROM expenses WHERE tenant_id = $1 AND tax_year = $2`,
        [tenantId, taxYear],
      );
      return {
        tax_year: taxYear,
        total: grand.rows[0].total,
        count: grand.rows[0].count,
        by_category: byCategory.rows,
        by_vendor: byVendor.rows,
      };
    },

    async getExpense(id: string): Promise<ExpenseWithFlags | undefined> {
      const r = await db.query(
        `SELECT e.*, ${DOC_EXISTS} AS has_documents
           FROM expenses e
          WHERE e.tenant_id = $1 AND e.id = $2`,
        [tenantId, id],
      );
      return r.rows[0] ? withFlags(r.rows[0]) : undefined;
    },

    async createExpense(input: NewExpense): Promise<ExpenseWithFlags> {
      // Enforce that any assigned category belongs to THIS tenant; never trust a
      // caller-supplied category_id to be in-tenant.
      if (input.category_id != null) {
        await assertCategoryInTenant(db, tenantId, input.category_id);
      }
      const r = await db.query<Expense>(
        `INSERT INTO expenses
           (tenant_id, category_id, expense_date, amount, vendor, payment_method, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          tenantId,
          input.category_id ?? null,
          input.expense_date,
          input.amount,
          input.vendor ?? null,
          input.payment_method ?? null,
          input.notes ?? null,
        ],
      );
      // A brand-new expense has no documents yet.
      return withFlags({ ...r.rows[0], has_documents: false });
    },

    // Returns the updated row, or undefined if no expense with that id exists in
    // this tenant. Throws CategoryNotInTenantError for an out-of-tenant category.
    async updateExpense(id: string, patch: ExpensePatch): Promise<ExpenseWithFlags | undefined> {
      if (patch.category_id != null) {
        await assertCategoryInTenant(db, tenantId, patch.category_id);
      }
      const sets: string[] = [];
      const values: unknown[] = [];
      let i = 1;
      for (const col of UPDATABLE_COLUMNS) {
        if (col in patch) {
          sets.push(`${col} = $${i++}`);
          values.push(patch[col] ?? null);
        }
      }
      if (sets.length === 0) {
        // Nothing to change; return the current row (or undefined if not found).
        return this.getExpense(id);
      }
      values.push(tenantId, id);
      const r = await db.query<Expense>(
        `UPDATE expenses SET ${sets.join(', ')}
         WHERE tenant_id = $${i++} AND id = $${i}
         RETURNING *`,
        values,
      );
      if (!r.rows[0]) return undefined;
      // Re-read the doc flag rather than guess it.
      return this.getExpense(id);
    },

    // Returns true if a row was deleted (i.e. existed in this tenant).
    async deleteExpense(id: string): Promise<boolean> {
      const r = await db.query('DELETE FROM expenses WHERE tenant_id = $1 AND id = $2', [
        tenantId,
        id,
      ]);
      return (r.rowCount ?? 0) > 0;
    },

    // ---- Documents (always scoped to this tenant + the owning expense) ----

    // Returns undefined if the expense isn't in this tenant (caller -> 404).
    async addDocument(expenseId: string, doc: NewDocument): Promise<Document | undefined> {
      const owns = await db.query('SELECT 1 FROM expenses WHERE tenant_id = $1 AND id = $2', [
        tenantId,
        expenseId,
      ]);
      if (owns.rowCount === 0) return undefined;
      const r = await db.query<Document>(
        `INSERT INTO documents
           (tenant_id, expense_id, storage_key, filename, mimetype, size_bytes)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [tenantId, expenseId, doc.storage_key, doc.filename, doc.mimetype, doc.size_bytes],
      );
      return r.rows[0];
    },

    // Returns undefined if the expense isn't in this tenant (caller -> 404).
    async listDocuments(expenseId: string): Promise<Document[] | undefined> {
      const owns = await db.query('SELECT 1 FROM expenses WHERE tenant_id = $1 AND id = $2', [
        tenantId,
        expenseId,
      ]);
      if (owns.rowCount === 0) return undefined;
      const r = await db.query<Document>(
        'SELECT * FROM documents WHERE tenant_id = $1 AND expense_id = $2 ORDER BY uploaded_at',
        [tenantId, expenseId],
      );
      return r.rows;
    },

    async getDocument(id: string): Promise<Document | undefined> {
      const r = await db.query<Document>(
        'SELECT * FROM documents WHERE tenant_id = $1 AND id = $2',
        [tenantId, id],
      );
      return r.rows[0];
    },

    // Deletes and returns the row (so the caller can remove the stored object),
    // or undefined if it isn't in this tenant.
    async deleteDocument(id: string): Promise<Document | undefined> {
      const r = await db.query<Document>(
        'DELETE FROM documents WHERE tenant_id = $1 AND id = $2 RETURNING *',
        [tenantId, id],
      );
      return r.rows[0];
    },
  };
}

// Whether the expense has at least one linked document (in the same tenant).
const DOC_EXISTS =
  'EXISTS (SELECT 1 FROM documents d WHERE d.expense_id = e.id AND d.tenant_id = e.tenant_id)';

function withFlags(row: Expense & { has_documents: boolean }): ExpenseWithFlags {
  return { ...row, missing_documentation: !row.has_documents };
}

async function assertCategoryInTenant(db: Db, tenantId: string, categoryId: string): Promise<void> {
  const c = await db.query('SELECT 1 FROM categories WHERE tenant_id = $1 AND id = $2', [
    tenantId,
    categoryId,
  ]);
  if (c.rowCount === 0) throw new CategoryNotInTenantError();
}

export type TenantRepository = ReturnType<typeof tenantScope>;
