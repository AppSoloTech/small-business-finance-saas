# Getting Started (Local WSL Development)

This guide takes you from a fresh clone to a running app — a backend API and a
React frontend — on **WSL (Debian)**. It's written to be *didactic*: each step
explains not just *what* to run, but *why*, so you understand the system as you
set it up.

> **Who this is for:** a new developer setting up the project locally. No prior
> knowledge of the codebase is assumed.

---

## 1. What you're setting up

This is a small-business **expense-tracking SaaS**. It has two parts that run
separately during development:

```
client/   React + TypeScript UI         (Vite dev server, http://localhost:5173)
server/   Node + Express + PostgreSQL    (API, http://localhost:3000)
```

A few design facts worth knowing up front, because they shape the setup:

- **Multi-tenant from day one.** Every row of business data belongs to a
  *tenant* (a business). Even though the UI shows a single business, the data
  model and API enforce per-tenant isolation. You log in as a *user*, and your
  token determines which tenant's data you can see.
- **Database migrations, never ad-hoc edits.** The schema is built up by ordered
  SQL files in `server/migrations/`. You apply them with a script; you never
  hand-edit tables.
- **A storage "seam" for documents.** Uploaded receipts/invoices are stored
  through a `StorageProvider` interface. Locally that's the filesystem
  (`server/uploads/`); in production it will be Azure Blob Storage. Application
  code only ever talks to the interface, so switching is a config change.
- **Secrets live in `.env`.** A single `.env` file at the project root holds
  local database credentials and the token-signing secret. It is **gitignored**
  and must never be committed. `.env.example` is the committed template.

Request flow once everything is running:

```
Browser → Vite dev server (5173) → proxies /api/* → Express (3000) → PostgreSQL
```

---

## 2. Prerequisites

Everything runs **inside the WSL (Debian) shell**, on the Linux filesystem
(e.g. `/home/<you>/apps/...`), **not** under `/mnt/c`. Mixing in Windows paths
causes line-ending and performance problems, so keep the project on the Linux
side.

You need three things. Check each:

```bash
node -v     # need v22.6+ ; this project is developed on v24.x
npm -v
psql --version   # PostgreSQL 14+ ; developed on 17.x
```

> **Why Node 22.6+?** The server runs TypeScript files *directly* (e.g.
> `node src/index.ts`) using Node's built-in type stripping. That feature
> landed in 22.6 and is on by default in 23.6+/24. Older Node won't run the
> `.ts` entry points.

If anything is missing:

```bash
# Node (via nvm is easiest):
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
#   then restart the shell and:  nvm install 24

# PostgreSQL:
sudo apt update && sudo apt install -y postgresql
sudo service postgresql start      # start the local server
```

Confirm Postgres is actually accepting connections:

```bash
pg_isready          # expect: ... accepting connections
```

---

## 3. Get the code

```bash
cd ~/apps                         # or wherever you keep projects (Linux fs!)
git clone <repository-url> small-business-finance-saas
cd small-business-finance-saas
```

Project layout you'll be working in:

```
small-business-finance-saas/
├── client/          React app
├── server/          Express API, migrations, seed, tests
│   ├── migrations/  ordered .sql schema files
│   ├── src/         app code (config, db, api, storage, auth)
│   └── uploads/     local document storage (gitignored)
├── .env.example     template for the file you create next
└── GETTING_STARTED.md
```

---

## 4. Create the PostgreSQL database

The app talks to a database named **`smb_finance`** by default. You need a
database and a role (user) that can access it.

**Option A — quick (use the built-in `postgres` superuser).** Fine for a
throwaway local setup:

```bash
sudo -u postgres psql -c "CREATE DATABASE smb_finance;"
# set/learn the postgres password if you don't have one:
sudo -u postgres psql -c "ALTER USER postgres PASSWORD 'postgres';"
```

**Option B — recommended (a dedicated app role).** Keeps this project isolated
from anything else in your local Postgres:

```bash
sudo -u postgres psql <<'SQL'
CREATE ROLE smb_app WITH LOGIN PASSWORD 'change-me-locally';
CREATE DATABASE smb_finance OWNER smb_app;
SQL
```

> **Why a separate database?** A shared "scratch" database invites table-name
> collisions and accidental data loss between projects. One database per app is
> the safe default.

The test suite also creates and drops **temporary** databases (e.g.
`smb_finance_test_api`) automatically while it runs. That means whichever role
you use in `.env` needs permission to create databases. The `postgres`
superuser has this; a dedicated role needs `CREATEDB`:

```bash
sudo -u postgres psql -c "ALTER ROLE smb_app CREATEDB;"
```

---

## 5. Configure environment (`.env`)

Copy the template and fill in real local values:

```bash
cp .env.example .env
```

Open `.env` and set the values to match what you created in step 4. Here's what
each key means:

| Key | What it's for |
| --- | --- |
| `PORT` | Port the Express API listens on (default `3000`). |
| `NODE_ENV` | `development` locally. |
| `DB_HOST` / `DB_PORT` | Where Postgres is — `localhost` / `5432` in WSL. |
| `DB_NAME` | The database from step 4 (`smb_finance`). |
| `DB_USER` / `DB_PASSWORD` | The role + password from step 4. |
| `STORAGE_DRIVER` | `local` now. `azure` is the future value (not implemented yet). |
| `LOCAL_UPLOAD_DIR` | Where uploaded files are written (`server/uploads`). |
| `APP_SECRET` | Secret used to sign login tokens. Any non-empty string locally; use a strong random value in production. |

> **Never commit `.env`.** It contains real credentials. The repo already
> ignores it; verify with `git check-ignore .env` (it should print `.env`).
> Share placeholders via `.env.example` instead.

---

## 6. Set up and start the backend

All backend commands run from the `server/` directory.

```bash
cd server
npm install            # install dependencies
```

**Step 6a — prove the database connection works.** Before doing anything else,
run the connection smoke test. It connects using your `.env` values and prints a
redacted summary:

```bash
npm run db:smoke
# ✅ Postgres connection OK
#    host=localhost:5432 db=smb_finance user=...
```

If this fails, fix `.env` / Postgres before continuing — nothing else will work
until it passes.

**Step 6b — create the schema.** Apply the migrations. This builds the
`tenants`, `users`, `categories`, `expenses`, and `documents` tables on a fresh
database:

```bash
npm run migrate:up
# ✅ applied N migration(s): 0001_init.sql, 0002_user_email_unique.sql (db=smb_finance)
```

> Running it again is safe — it only applies migrations that haven't run yet.
> To roll back the most recent migration: `npm run migrate:down`.

**Step 6c — seed starter data.** This creates the demo business
(**AppSolo LLC**), its default tax-relevant expense categories, and a demo login
user:

```bash
npm run seed
# ✅ seeded tenant "AppSolo LLC" (...); added 15 default categories; demo user created
```

This gives you a **login you can use immediately**:

```
email:    owner@appsolo.test
password: AppSolo!123
```

(These defaults come from `.env` — `DEMO_EMAIL` / `DEMO_PASSWORD` — and are for
local development only.)

**Step 6d — run the API.** `dev` restarts on file changes:

```bash
npm run dev
# server listening on :3000
```

Leave this running. In another WSL terminal, sanity-check it:

```bash
curl http://localhost:3000/health       # {"status":"ok"}
curl http://localhost:3000/health/db    # {"db":"ok"}
```

---

## 7. Set up and start the frontend

Open a **second** WSL terminal (keep the backend running in the first).

```bash
cd ~/apps/small-business-finance-saas/client
npm install
npm run dev
# Vite ... Local: http://localhost:5173/
```

Open **http://localhost:5173** in your browser.

> **How the two talk:** the Vite dev server proxies any request starting with
> `/api` to the backend on port 3000 (configured in `client/vite.config.ts`).
> So the frontend code just calls `/api/...` and doesn't need to know the
> backend's address.

---

## 8. Log in and try it

1. At the login screen, enter the demo credentials from step 6c.
2. You'll land on **Expenses**. Try:
   - **New expense** → fill date + amount, pick a category, save.
   - Toggle **Missing documentation only** to filter.
   - Click **Docs** on a row to upload a receipt; the "Missing" badge clears.
   - Edit / delete an expense.
3. Go to **Reports**, enter a tax year (e.g. `2025`), **View summary**, and
   **Download CSV** / **Download PDF**.

Uploaded files land in `server/uploads/` (gitignored) — that's the local
`StorageProvider` at work.

---

## 9. Verifying the app is healthy

These are the same checks the project treats as "working". Run them anytime.

**Backend** (from `server/`):

```bash
npm test          # runs the full test suite against throwaway databases
npm run build     # type-checks + compiles; must succeed with no errors
```

**Frontend** (from `client/`):

```bash
npm test          # Vitest component/flow tests
npm run build     # type-checks + production build; no type errors
```

> The backend tests spin up their own temporary databases, run migrations into
> them, and drop them at the end. They don't touch your `smb_finance` data —
> but the role in `.env` must be allowed to create databases (see step 4).

---

## 10. Command reference

**Backend (`server/`):**

| Command | Does |
| --- | --- |
| `npm run dev` | Run the API with auto-restart. |
| `npm start` | Run the API once (no watch). |
| `npm run db:smoke` | Test the DB connection from `.env`. |
| `npm run migrate:up` | Apply pending migrations. |
| `npm run migrate:down` | Roll back the last migration. |
| `npm run seed` | Seed AppSolo LLC + categories + demo user (idempotent). |
| `npm test` | Run backend tests. |
| `npm run build` | Type-check + compile. |

**Frontend (`client/`):**

| Command | Does |
| --- | --- |
| `npm run dev` | Start the Vite dev server. |
| `npm run build` | Type-check + production build. |
| `npm run preview` | Serve the production build locally. |
| `npm test` | Run Vitest tests. |

---

## 11. Troubleshooting

**`db:smoke` fails / `ECONNREFUSED`.**
Postgres isn't running or `.env` is wrong. Start it (`sudo service postgresql
start`), confirm with `pg_isready`, and double-check `DB_*` values.

**`password authentication failed`.**
The `DB_USER`/`DB_PASSWORD` in `.env` don't match a real Postgres role. Re-check
step 4. You can set a password with
`sudo -u postgres psql -c "ALTER USER <user> PASSWORD '<pw>';"`.

**`role "<name>" does not exist`.**
Create the role (step 4, Option B) or point `DB_USER` at one that exists.

**Tests fail with "permission denied to create database".**
The `.env` role lacks `CREATEDB`. Grant it:
`sudo -u postgres psql -c "ALTER ROLE <user> CREATEDB;"`.

**Login fails in the UI.**
Make sure you ran `npm run seed`, and that the backend (`npm run dev`) is
running so the Vite proxy can reach it.

**`relation "..." already exists` on `migrate:up`.**
Your `DB_NAME` points at a database that already has conflicting tables. Use a
fresh, dedicated database (step 4).

**Frontend loads but API calls fail.**
The backend isn't running on port 3000, or `PORT` in `.env` was changed. The
Vite proxy expects the API at `http://localhost:3000`.

---

## 12. A note on production / Azure

Deployment is intentionally **out of scope** for local development. The app is
built so that going to Azure later is mostly configuration:

- Set `STORAGE_DRIVER=azure` (once the Azure storage implementation is added) to
  move document storage off local disk.
- Point `DB_*` at the managed PostgreSQL instance.
- Set a strong `APP_SECRET`.

Do **not** configure Azure deployment as part of local setup.

---

You're set up. Backend on `:3000`, frontend on `:5173`, demo login ready, and
`npm test` / `npm run build` green in both packages. Welcome aboard.
