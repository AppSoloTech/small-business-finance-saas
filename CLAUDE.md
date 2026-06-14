# CLAUDE.md
<!-- Auto-loaded every session and every /goal turn. Keep it durable and lean:
     identity, stack, rules, conventions. NOT a task list. -->

## What this project is
A web app that helps small business owners track expenses and stay organized
for taxes. AppSolo LLC is the primary test case, but ALL data structures,
terminology, and UI must stay generic and multi-tenant-ready so the product
can be marketed to other users. Treat this as a SaaS from day one.

## Tech stack (do not substitute without asking)
- Frontend: React
- Backend: Node / Express
- Database: PostgreSQL
- Deployment target: Azure (App Service + Azure Blob Storage for uploaded documents)

## Hard rules
<!-- These are the guardrails the autonomous loop must not cross. -->
- Multi-tenant from the start: every domain table is scoped to a tenant/business,
  and the auth layer enforces per-tenant data isolation. Even if the MVP UI exposes
  only one business, the data model must not assume a single user.
- Do NOT add bank integrations or automated transaction imports in the MVP.
- Do NOT store uploaded files as binary blobs in Postgres; store them in blob
  storage and keep a reference (key/URL) in the database.
- Prioritize simplicity, business usefulness, and tax-readiness over automation.
- Use database migrations for every schema change (no ad-hoc schema edits).
- Ask before scaffolding a new major area; propose structure, then build.

## Conventions
<!-- Grows as the project does. Seed it now, refine later. -->
- Expense categories are user-editable, seeded with sensible tax-relevant defaults.
- Reports/exports (CSV and PDF) are always scoped by tax year.
- Commit in small, reviewable increments with clear messages.

## Secrets & environment
- A local `.env` in the project root holds local PostgreSQL credentials. READ it
  for local config; NEVER commit it. Verify `.env` is in `.gitignore` before any commit.
- Commit a `.env.example` with placeholder keys (no real values) instead.
- Never print, log, or paste real credential values into code, commits, or output.
- Test files and real receipts should never get committed.
- .env.example, include the new STORAGE_DRIVER=local line (with a comment noting azure is the future value) so the config seam is visible to anyone reading the repo.

## Git conventions
- Work locally for now; deployment to Azure comes later (do not configure Azure deploy yet).
- Branch per phase: e.g. `feat/phase-1-foundation`. Do not commit directly to main.
- Conventional Commits format: `feat:`, `fix:`, `chore:`, `docs:`, `test:`, etc.
- Small, atomic commits with clear messages. Open work stays on its branch until reviewed.
- Never run destructive git commands (force-push, hard reset on shared history,
  branch deletion) without asking.

## How to verify the app is healthy
<!-- The /goal evaluator runs real commands. Tell it which ones mean "working." -->
- Backend: `npm test` passes and `npm run build` succeeds.
- Frontend: `npm run build` succeeds with no type errors.
- Migrations run cleanly against a fresh database.

## Where to look
- Full feature spec and phase plan: see SPEC.md
- For the current objective, follow the active /goal condition.

## Development environment (WSL / Debian)
- Development happens inside WSL (Debian), not native Windows. Run all commands
  (npm, git, psql, migrations) inside the WSL shell.
- The project lives on the Linux filesystem (e.g. /home/AppSolo/apps/small-business-finance-saas), NOT under /mnt/c.
  Do not assume or create Windows-path dependencies.
- Local PostgreSQL connection details come from `.env` refer to the WSL Postgres instance.
- Enforce LF line endings (a `.gitattributes` with `* text=auto eol=lf` is expected).
  Do not introduce CRLF.
- Local uploads dir and node_modules stay gitignored; never commit them.