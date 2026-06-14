import { app } from './app.ts';
import { env } from './config/env.ts';

app.listen(env.appPort, () => {
  console.log(`server listening on :${env.appPort}`);
});
