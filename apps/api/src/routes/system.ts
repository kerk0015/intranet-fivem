import { query } from '@intranet/database';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { getLiveServer, getServerStatus, isBridgeConnected } from '../lib/live.js';

async function dbPing(fn: () => Promise<unknown>): Promise<{ ok: boolean; latencyMs: number | null; error?: string }> {
  const t = performance.now();
  try {
    await fn();
    return { ok: true, latencyMs: Math.round(performance.now() - t) };
  } catch (e) {
    return { ok: false, latencyMs: null, error: (e as Error).message.slice(0, 120) };
  }
}

const systemRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  /** Healthcheck público mínimo (para PM2/systemd/Nginx): no revela detalles internos. */
  app.get('/health', { config: { public: true, rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { tags: ['system'] } }, async (_req, reply) => {
    const db = await dbPing(() => query(ctx.db.intranet, 'SELECT 1'));
    return reply.status(db.ok ? 200 : 503).send({ status: db.ok ? 'ok' : 'degraded' });
  });

  app.get('/status', { config: { permission: 'dashboard.view' }, schema: { tags: ['system'], summary: 'Estado de servicios (FiveM, MariaDB, Redis, bridge)' } }, async () => {
    const [fivemDb, intranetDb] = await Promise.all([
      dbPing(() => query(ctx.db.fivem, 'SELECT 1')),
      dbPing(() => query(ctx.db.intranet, 'SELECT 1')),
    ]);
    const redis = { ok: await ctx.kv.ping(), kind: ctx.kv.kind };
    const server = await getServerStatus(ctx);
    return { fivemDb, intranetDb, redis, fivem: server, apiUptimeSeconds: Math.round((Date.now() - ctx.startedAt.getTime()) / 1000) };
  });

  app.get('/system/details', { config: { permission: 'system.view' }, schema: { tags: ['system'] } }, async () => {
    const live = await getLiveServer(ctx);
    const migrations = await query(ctx.db.intranet, 'SELECT version, name, applied_at FROM intranet_schema_migrations ORDER BY version');
    const queue = await query(ctx.db.intranet, 'SELECT status, COUNT(*) AS count FROM intranet_action_queue WHERE created_at > DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 7 DAY) GROUP BY status');
    return {
      node: process.version, memoryMb: Math.round(process.memoryUsage().rss / 1048576), env: ctx.cfg.NODE_ENV,
      bridge: { connected: isBridgeConnected(ctx, live), lastHeartbeatAt: live?.lastHeartbeatAt ?? null, resources: live?.resources ?? {} },
      fivemWritesEnabled: ctx.cfg.FIVEM_DB_WRITES_ENABLED, geoip: ctx.geo.enabled, redis: ctx.kv.kind,
      migrations, actionQueue: queue,
    };
  });
};

export default systemRoutes;
