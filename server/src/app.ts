import express from 'express';
import { pool } from './db/pool.ts';

export const app = express();
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// Confirms the server can reach Postgres using .env values.
app.get('/health/db', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ db: 'ok' });
  } catch {
    res.status(500).json({ db: 'error' });
  }
});
