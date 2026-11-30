import { loadConfig } from './config.js';
import { buildApp } from './app.js';
import { attachRealtime } from './lib/realtime.js';
import { startBackgroundJobs } from './lib/jobs.js';

const cfg = loadConfig();
const app = await buildApp(cfg);
const { realtime } = attachRealtime(app.ctx, app.server);
app.ctx.realtime = realtime;
const stopJobs = startBackgroundJobs(app.ctx);

const shutdown = async (signal: string) => {
  app.log.info(`Recibido ${signal}, cerrando…`);
  stopJobs();
  await app.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ host: cfg.API_HOST, port: cfg.API_PORT });
