import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { DataCipher } from '@intranet/auth';
import { createPool } from '@intranet/database';
import Fastify, { type FastifyInstance } from 'fastify';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import type { AppConfig } from './config.js';
import type { AppContext } from './lib/context.js';
import { GeoIp } from './lib/geoip.js';
import { createKV, type KV } from './lib/kv.js';
import { NullRealtime } from './lib/realtime.js';
import security from './plugins/security.js';
import { registerRoutes } from './routes/index.js';

export async function buildApp(cfg: AppConfig, overrides: { kv?: KV } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: cfg.LOG_LEVEL,
      redact: { paths: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-bridge-signature"]', 'res.headers["set-cookie"]'], censor: '[redactado]' },
      ...(cfg.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty', options: { translateTime: 'SYS:standard' } } } : {}),
    },
    trustProxy: cfg.TRUST_PROXY === 'true' ? true : cfg.TRUST_PROXY === 'false' ? false : cfg.TRUST_PROXY,
    bodyLimit: 1024 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const kv = overrides.kv ?? (await createKV(cfg.REDIS_URL, cfg.REDIS_REQUIRED));
  const ctx: AppContext = {
    cfg,
    db: {
      fivem: createPool({ host: cfg.FIVEM_DB_HOST, port: cfg.FIVEM_DB_PORT, user: cfg.FIVEM_DB_READ_USER, password: cfg.FIVEM_DB_READ_PASSWORD, database: cfg.FIVEM_DB_NAME, ssl: cfg.FIVEM_DB_SSL }),
      fivemWrite: cfg.FIVEM_DB_WRITES_ENABLED
        ? createPool({ host: cfg.FIVEM_DB_HOST, port: cfg.FIVEM_DB_PORT, user: cfg.FIVEM_DB_WRITE_USER!, password: cfg.FIVEM_DB_WRITE_PASSWORD!, database: cfg.FIVEM_DB_NAME, connectionLimit: 3, ssl: cfg.FIVEM_DB_SSL })
        : null,
      intranet: createPool({ host: cfg.INTRANET_DB_HOST, port: cfg.INTRANET_DB_PORT, user: cfg.INTRANET_DB_USER, password: cfg.INTRANET_DB_PASSWORD, database: cfg.INTRANET_DB_NAME, ssl: cfg.INTRANET_DB_SSL }),
    },
    kv,
    cipher: new DataCipher(cfg.DATA_ENCRYPTION_KEY),
    geo: await GeoIp.open(cfg.GEOIP_DB_PATH),
    log: app.log,
    realtime: new NullRealtime(),
    startedAt: new Date(),
  };
  app.decorate('ctx', ctx);

  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: '1 minute',
    ...(kv.kind === 'redis' && kv.redis ? { redis: kv.redis } : {}),
    keyGenerator: (req) => req.ip,
    // En pruebas automatizadas (NODE_ENV=test) el límite solo se aplica si la prueba lo solicita explícitamente.
    ...(cfg.NODE_ENV === 'test' ? { allowList: (req: { headers: Record<string, unknown> }) => req.headers['x-test-ratelimit'] !== 'on' } : {}),
  });
  if (cfg.OPENAPI_ENABLED || cfg.NODE_ENV !== 'production') {
    await app.register(swagger, {
      openapi: {
        info: { title: 'Maleanteo RP - Intranet API', version: '1.0.0', description: 'API interna. Todas las rutas requieren sesión salvo las marcadas como públicas.' },
        components: { securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: cfg.SESSION_COOKIE_NAME } } },
        security: [{ session: [] }],
      },
      transform: jsonSchemaTransform,
    });
    await app.register(swaggerUi, { routePrefix: '/api/docs', uiConfig: { docExpansion: 'none' } });
  }
  await app.register(security);
  await registerRoutes(app);

  app.addHook('onClose', async () => {
    await Promise.allSettled([ctx.db.fivem.end(), ctx.db.intranet.end(), ctx.db.fivemWrite?.end()]);
    if (kv.kind === 'redis') kv.redis?.disconnect();
  });
  return app;
}
