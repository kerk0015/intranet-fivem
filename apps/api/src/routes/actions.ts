import { query, queryOne } from '@intranet/database';
import { BRIDGE_ACTIONS, GENERIC_ACTIONS, reasonSchema, type BridgeActionType } from '@intranet/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { enqueueAction, adminPermissionAllowed } from '../lib/actions.js';
import { notFound } from '../lib/errors.js';
import { audit } from '../lib/http.js';

const actionsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  app.get('/catalog', { config: { permission: 'fivem.actions' }, schema: { tags: ['fivem'] } }, async (req) => {
    const p = req.principal!;
    return Promise.all(GENERIC_ACTIONS.map(async (k) => {
      const d = BRIDGE_ACTIONS[k];
      const allowed = p.grade >= d.minGrade && p.permissions.includes(d.permission) && (!d.adminPermission || await adminPermissionAllowed(ctx, p.grade, d.adminPermission));
      return { type: k, label: d.label, adminPermission: d.adminPermission, minGrade: d.minGrade, allowed };
    }));
  });

  app.post('/', {
    config: { permission: 'fivem.actions', rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: { tags: ['fivem'], summary: 'Solicitar acción autorizada en FiveM', body: z.object({ type: z.enum(GENERIC_ACTIONS as [BridgeActionType, ...BridgeActionType[]]), payload: z.record(z.string(), z.unknown()), targetIdentifier: z.string().regex(/^[0-9a-f]{40}$/).nullable(), reason: reasonSchema }) },
  }, async (req) => {
    const r = await enqueueAction(ctx, req.principal!, req.body.type, req.body.payload, req.body.reason, req.body.targetIdentifier);
    await audit(req, { action: `fivem.action_requested.${req.body.type}`, module: 'fivem', entityType: 'player', entityId: req.body.targetIdentifier, reason: req.body.reason, status: 'success', after: { actionId: r.id, payload: req.body.payload } });
    return r;
  });

  app.get('/', { config: { permission: 'fivem.actions' }, schema: { tags: ['fivem'], querystring: z.object({ mine: z.enum(['true', 'false']).default('true') }) } }, async (req) =>
    query(ctx.db.intranet, `SELECT a.id, a.type, a.status, a.target_identifier, a.reason, a.error, a.created_at, a.finished_at, a.expires_at, u.display_name AS requested_by
      FROM intranet_action_queue a LEFT JOIN intranet_users u ON u.id = a.requested_by ${req.query.mine === 'true' ? 'WHERE a.requested_by = ?' : ''} ORDER BY a.created_at DESC LIMIT 100`,
      req.query.mine === 'true' ? [req.principal!.userId] : []));

  app.get('/:id', { config: { permission: 'fivem.actions' }, schema: { tags: ['fivem'], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const a = await queryOne(ctx.db.intranet, 'SELECT id, type, status, payload, target_identifier, reason, result, error, created_at, claimed_at, finished_at, expires_at FROM intranet_action_queue WHERE id = ?', [req.params.id]);
    if (!a) throw notFound();
    return a;
  });

};

export default actionsRoutes;
