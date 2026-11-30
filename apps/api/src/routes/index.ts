import type { FastifyInstance } from 'fastify';
import actionsRoutes from './actions.js';
import assetsRoutes from './assets.js';
import authRoutes from './auth.js';
import bridgeRoutes from './bridge.js';
import corporateRoutes from './corporate.js';
import dashboardRoutes from './dashboard.js';
import factionsRoutes from './factions.js';
import governanceRoutes from './governance.js';
import mafiasRoutes from './mafias.js';
import playersRoutes from './players.js';
import sanctionsRoutes from './sanctions.js';
import staffRoutes from './staff.js';
import systemRoutes from './system.js';
import ticketsRoutes from './tickets.js';

export async function registerRoutes(app: FastifyInstance): Promise<void> {
  await app.register(systemRoutes, { prefix: '/api' });
  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(bridgeRoutes, { prefix: '/api/bridge' });
  await app.register(dashboardRoutes, { prefix: '/api/dashboard' });
  await app.register(playersRoutes, { prefix: '/api/players' });
  await app.register(factionsRoutes, { prefix: '/api/factions' });
  await app.register(mafiasRoutes, { prefix: '/api/mafias' });
  await app.register(assetsRoutes, { prefix: '/api' });
  await app.register(staffRoutes, { prefix: '/api/staff' });
  await app.register(sanctionsRoutes, { prefix: '/api/sanctions' });
  await app.register(ticketsRoutes, { prefix: '/api/tickets' });
  await app.register(actionsRoutes, { prefix: '/api/actions' });
  await app.register(corporateRoutes, { prefix: '/api' });
  await app.register(governanceRoutes, { prefix: '/api' });
}
