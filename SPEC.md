# SPEC.md
<!-- Durable feature spec + phased plan. CLAUDE.md points here.
     Each phase is sized to become one /goal run. Review + commit between phases. -->

## Goal
Build a marketable expense-tracking SaaS, tested on AppSolo LLC. Generic,
multi-tenant, tax-ready. MVP first; no bank integrations. Develop locally now;
deploy to Azure later.

## Environment (current)
- Local development against a local PostgreSQL instance.
- Credentials live in root `.env` (gitignored). Use `.env.example` for shared placeholders.
- Azure (App Service + Blob Storage) is the eventual target but is OUT OF SCOPE until the MVP runs locally.
- Host OS: developing inside WSL (Debian). Project on the Linux filesystem.
- PostgreSQL runs locally and is reached via `.env` connection settings
  (Postgres runs inside WSL [localhost]).

## Core features (MVP)
- Record expenses: date, amount, vendor, payment method, notes
- Attach supporting documents: receipts, invoices, proof of payment
- Categorize expenses with customizable, tax-relevant categories
- Flag and track missing or incomplete documentation
- Filter and group by tax year, category, and vendor
- Export clean, accountant-ready reports (CSV / PDF), scoped by tax year

## Git workflow
- Existing repo. Branch per phase (`feat/phase-N-...`), Conventional Commits, no direct commits to main.
- Each phase ends with the branch ready for review; you merge.

## Storage abstraction (durable design rule)
<!-- This is the seam that makes "local now, Azure later" painless.
     The loop must build against this interface, NOT against local disk directly. -->

All document storage goes through a single `StorageProvider` interface. Application
and API code depend ONLY on this interface, never on filesystem or Azure SDK calls
directly. Two implementations:
- `LocalStorageProvider` — used now; writes to a local directory (e.g. `server/uploads/`,
  which must be gitignored).
- `AzureBlobStorageProvider` — added later; same interface, backed by Azure Blob Storage.

The active provider is selected by an env var (e.g. `STORAGE_DRIVER=local|azure`) read
from `.env`, so switching to Azure is a config change plus one new file, not a refactor.

Interface contract (adapt naming to the codebase, keep the shape):
- `save(file, metadata) -> { key }`        // store bytes, return an opaque storage key
- `get(key) -> stream | buffer`            // retrieve by key
- `getUrl(key) -> string`                  // a URL/path the client can use to fetch it
- `delete(key) -> void`                    // remove by key
- `exists(key) -> boolean`                 // check presence

Rules:
- The database stores only the `key` (and metadata: filename, mimetype, size, uploaded_at),
  never the file bytes.
- No business logic branches on which provider is active; the interface hides that.
- Keys are opaque strings; callers never assume they are filesystem paths.

## Phased build plan
<!-- Run ONE /goal per phase. Create the branch, let the loop work, review the diff,
     commit/merge, then start the next phase. -->

### Phase 0 — Repo hygiene (quick, do first)
Confirm `.gitignore` excludes `.env`, `node_modules`, build output. Add `.env.example`
with placeholder keys. Establish project folder structure (client/ + server/).
Verifiable end state: `.env` is untracked (`git status` clean of it); `.env.example` exists;
`.gitignore` covers env, deps, and build artifacts.
- `.gitattributes` exists enforcing LF line endings (`* text=auto eol=lf`).
- The server successfully connects to local PostgreSQL using `.env` values
  (a connection smoke-test succeeds inside WSL).

### Phase 1 — Foundation & data model
Scaffold React client + Express server. Connect server to local Postgres using `.env`.
Tenant + user tables with per-tenant isolation; expenses, categories, and document-
reference tables. Migrations for all of it. Seed default tax-relevant categories.
Verifiable end state: migrations run cleanly on a fresh local DB; server connects to
local Postgres; backend tests pass; client and server builds succeed.

### Phase 2 — Expense CRUD + API
Create/read/update/delete expenses scoped to a tenant, with category assignment.
Verifiable end state: API tests for all CRUD paths pass; a tenant-isolation test passes.

### Phase 3 — Document attachments
Implement the `StorageProvider` interface defined above, with `LocalStorageProvider`
as the active driver (writes to a gitignored local uploads directory). Wire uploads of
receipts/invoices/proof-of-payment through the interface: store the returned key plus
metadata (filename, mimetype, size, uploaded_at) in a document-reference row linked to
an expense. Flag expenses that have no linked document.
Do NOT call the filesystem or any Azure SDK directly from API/business code — only through
the interface. Do NOT add the Azure implementation yet (its seam must exist, not its code).
Verifiable end state: upload + retrieval go through `StorageProvider`; a test stores and
retrieves a file by key; the document row persists the key + metadata (not bytes); a
missing-documentation flag test passes; all tests pass and builds succeed.

### Phase 4 — Filtering & reports
Filter/group by tax year, category, vendor. CSV and PDF export scoped by tax year.
Verifiable end state: export tests produce a valid file for a given tax year; tests pass.

### Phase 5 — UI polish & auth surface
Clean React UI over the above; basic auth/login; one business exposed in UI.
Verifiable end state: frontend builds with no type errors; key flows have passing tests.