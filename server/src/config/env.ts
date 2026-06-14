// Loads configuration from the project-root .env (one seam for local dev and,
// later, Azure). Never hard-code credentials here.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../../.env') });

const required = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'] as const;
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  throw new Error(`Missing required .env keys: ${missing.join(', ')}`);
}

export const env = {
  host: process.env.DB_HOST as string,
  port: Number(process.env.DB_PORT),
  database: process.env.DB_NAME as string,
  user: process.env.DB_USER as string,
  password: process.env.DB_PASSWORD as string,
  appPort: Number(process.env.PORT ?? 3000),
};

// Connection config, optionally against a different database name (used by tests
// to target a throwaway DB and the `postgres` maintenance DB).
export function dbConfig(databaseName: string = env.database) {
  return {
    host: env.host,
    port: env.port,
    user: env.user,
    password: env.password,
    database: databaseName,
  };
}
