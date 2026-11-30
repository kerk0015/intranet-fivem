import type { FastifyInstance } from 'fastify';
import authRoutes from './auth.js';
import bridgeRoutes from './bridge.js';
import playersRoutes from './players.js';
import systemRoutes from './system.js';

export async function registerRoutes(app: FastifyInstance): Promise<void> {
  await app.register(systemRoutes, { prefix: '/api' });
  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(bridgeRoutes, { prefix: '/api/bridge' });
  await app.register(playersRoutes, { prefix: '/api/players' });
}
