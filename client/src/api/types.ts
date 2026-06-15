export interface Category {
  id: string;
  name: string;
  is_default: boolean;
}

export interface Expense {
  id: string;
  category_id: string | null;
  expense_date: string;
  amount: string;
  vendor: string | null;
  payment_method: string | null;
  notes: string | null;
  tax_year: number;
  has_documents: boolean;
  missing_documentation: boolean;
}

export interface ExpenseInput {
  expense_date: string;
  amount: number;
  category_id?: string | null;
  vendor?: string | null;
  payment_method?: string | null;
  notes?: string | null;
}

export interface DocumentRef {
  id: string;
  expense_id: string;
  filename: string;
  mimetype: string;
  size_bytes: string;
  uploaded_at: string;
}

export interface AuthUser {
  id: string;
  email: string;
  role: string;
  tenant_id: string;
}

export interface ExpenseFilters {
  tax_year?: string;
  category_id?: string;
  vendor?: string;
  missing_docs?: boolean;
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

export interface ReportSummary {
  tax_year: number;
  total: string;
  count: number;
  by_category: CategorySummary[];
  by_vendor: VendorSummary[];
}
