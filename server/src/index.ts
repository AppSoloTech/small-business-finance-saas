import { createApp } from './app.ts';
import { pool } from './db/pool.ts';
import { env } from './config/env.ts';

const app = createApp(pool);

app.listen(env.appPort, () => {
  console.log(`server listening on :${env.appPort}`);
});
