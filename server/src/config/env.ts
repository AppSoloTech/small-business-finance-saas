// Loads configuration from the project-root .env (one seam for local dev and,
// later, Azure). Never hard-code credentials here.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '../../..');
dotenv.config({ path: path.resolve(projectRoot, '.env') });

const required = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'] as const;
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  throw new Error(`Missing required .env keys: ${missing.join(', ')}`);
}

// Storage seam: 'local' now, 'azure' later. Selecting the driver is a config
// change, not a code change. LOCAL_UPLOAD_DIR is resolved to an absolute path.
const storageDriver = (process.env.STORAGE_DRIVER ?? 'local').toLowerCase();
const localUploadDir = path.resolve(projectRoot, process.env.LOCAL_UPLOAD_DIR ?? 'server/uploads');

export const env = {
  host: process.env.DB_HOST as string,
  port: Number(process.env.DB_PORT),
  database: process.env.DB_NAME as string,
  user: process.env.DB_USER as string,
  password: process.env.DB_PASSWORD as string,
  appPort: Number(process.env.PORT ?? 3000),
  storageDriver,
  localUploadDir,
  // Secret for signing session tokens. Dev default; set APP_SECRET in prod.
  appSecret: process.env.APP_SECRET ?? 'dev-insecure-secret-change-me',
  // Demo seed user credentials (test data, not a real secret).
  demoEmail: process.env.DEMO_EMAIL ?? 'owner@appsolo.test',
  demoPassword: process.env.DEMO_PASSWORD ?? 'AppSolo!123',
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
