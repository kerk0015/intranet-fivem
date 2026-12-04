import { execute, likeEscape, query, queryList, queryOne } from '@intranet/database';
import { paginationQuery, reasonSchema } from '@intranet/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { enqueueAction } from '../lib/actions.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { audit } from '../lib/http.js';
import { notifyByMinGrade } from '../lib/notify.js';
import { unifiedSanctionsSql } from '../lib/sanctions.js';

const SOURCES = ['bm_bans', 'fivem_bans', 'bans', 'sanctions', 'communityservice', 'ck_logs'] as const;
const refParams = z.object({ source: z.enum(SOURCES), sourceId: z.string().min(1).max(80) });

const sanctionsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  app.get('/systems', { config: { permission: 'sanctions.view' }, schema: { tags: ['sanctions'], summary: 'Detección del sistema de sanciones activo' } }, async () => {
    const rows = await query<{ source: string; total: number; last: Date | null; active: number }>(ctx.db.fivem,
      `SELECT source, COUNT(*) AS total, MAX(created_at) AS last, SUM(status = 'active') AS active FROM (${await unifiedSanctionsSql(ctx)}) u GROUP BY source`);
    const ai = await query<{ t: string; ai: number }>(ctx.db.fivem,
      "SELECT table_name AS t, auto_increment AS ai FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('bans','fivem_bans','sanctions','ck_logs')");
    return SOURCES.map((s) => {
      const r = rows.find((x) => x.source === s);
      return { source: s, total: Number(r?.total ?? 0), active: Number(r?.active ?? 0), lastRecord: r?.last ?? null, autoIncrement: ai.find((a) => a.t === s)?.ai ?? null };
    });
  });

  app.get('/', {
    config: { permission: 'sanctions.view' },
    schema: { tags: ['sanctions'], querystring: paginationQuery.extend({ type: z.string().max(30).optional(), status: z.enum(['active', 'expired', 'revoked', 'applied']).optional(), source: z.enum(SOURCES).optional() }) },
  }, async (req) => {
    const { page, pageSize, q, type, status, source, dir } = req.query;
    const where: string[] = []; const params: unknown[] = [];
    if (q) { const like = `%${likeEscape(q)}%`; where.push('(u.target_name LIKE ? OR u.staff_name LIKE ? OR u.reason LIKE ? OR u.target_identifier LIKE ? OR u.source_id = ?)'); params.push(like, like, like, like, q); }
    if (type === 'warn') where.push("u.type IN ('warn','warning','advertencia')");
    else if (type) { where.push('u.type = ?'); params.push(type); }
    if (status) { where.push('u.status = ?'); params.push(status); }
    if (source) { where.push('u.source = ?'); params.push(source); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = Number((await queryList<{ c: number }>(ctx.db.fivem, `SELECT COUNT(*) AS c FROM (${await unifiedSanctionsSql(ctx)}) u ${w}`, params))[0]?.c ?? 0);
    const items = await queryList(ctx.db.fivem, `SELECT * FROM (${await unifiedSanctionsSql(ctx)}) u ${w} ORDER BY u.created_at ${dir === 'asc' ? 'ASC' : 'DESC'} LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
    return { items, total, page, pageSize };
  });

  app.get('/:source/:sourceId', { config: { permission: 'sanctions.view' }, schema: { tags: ['sanctions'], params: refParams } }, async (req) => {
    const s = await queryOne(ctx.db.fivem, `SELECT * FROM (${await unifiedSanctionsSql(ctx)}) u WHERE u.source = ? AND u.source_id = ?`, [req.params.source, req.params.sourceId]);
    if (!s) throw notFound('Sanción no encontrada.');
    const identifiers = req.params.source === 'bm_bans' ? await query(ctx.db.fivem, "SELECT identifier FROM bm_ban_identifiers WHERE ban_id = ? AND identifier NOT LIKE 'ip:%'", [req.params.sourceId]) : [];
    const logs = req.params.source === 'bm_bans' ? await query(ctx.db.fivem, 'SELECT action, staff_name, details, created_at FROM bm_ban_logs WHERE ban_id = ? ORDER BY created_at', [req.params.sourceId]) : [];
    const reviews = await query(ctx.db.intranet, `SELECT r.id, r.kind, r.status, r.body, r.resolution, r.created_at, r.resolved_at, a.display_name AS author, b.display_name AS resolver
      FROM intranet_sanction_reviews r LEFT JOIN intranet_users a ON a.id = r.author_id LEFT JOIN intranet_users b ON b.id = r.resolved_by
      WHERE r.source = ? AND r.source_id = ? ORDER BY r.created_at`, [req.params.source, req.params.sourceId]);
    const actions = await query(ctx.db.intranet, "SELECT id, type, status, error, created_at FROM intranet_action_queue WHERE type IN ('ban','unban') AND JSON_VALUE(payload, '$.banId') = ? ORDER BY created_at DESC", [req.params.sourceId]);
    return { sanction: s, identifiers, resourceLogs: logs, reviews, actions };
  });

  app.post('/:source/:sourceId/reviews', {
    config: { permission: 'sanctions.view' },
    schema: { tags: ['sanctions'], summary: 'Añadir nota de revisión o registrar apelación', params: refParams, body: z.object({ kind: z.enum(['note', 'appeal', 'revocation_request']), body: z.string().trim().min(5).max(5000) }) },
  }, async (req) => {
    const s = await queryOne(ctx.db.fivem, `SELECT source FROM (${await unifiedSanctionsSql(ctx)}) u WHERE u.source = ? AND u.source_id = ?`, [req.params.source, req.params.sourceId]);
    if (!s) throw notFound('Sanción no encontrada.');
    const r = await execute(ctx.db.intranet, 'INSERT INTO intranet_sanction_reviews (source, source_id, kind, status, body, author_id) VALUES (?,?,?,?,?,?)',
      [req.params.source, req.params.sourceId, req.body.kind, req.body.kind === 'note' ? 'closed' : 'open', req.body.body, req.principal!.userId]);
    if (req.body.kind !== 'note') await notifyByMinGrade(ctx, 80, { type: 'admin', title: req.body.kind === 'appeal' ? 'Nueva apelación de sanción' : 'Solicitud de revocación', body: `${req.params.source} #${req.params.sourceId}`, link: `/sanciones/${req.params.source}/${encodeURIComponent(req.params.sourceId)}` });
    await audit(req, { action: `sanction.review_${req.body.kind}`, module: 'sanctions', entityType: req.params.source, entityId: req.params.sourceId });
    return { id: r.insertId };
  });

  app.post('/reviews/:id/resolve', {
    config: { permission: 'sanctions.appeals' },
    schema: { tags: ['sanctions'], params: z.object({ id: z.coerce.number().int().positive() }), body: z.object({ status: z.enum(['accepted', 'rejected']), resolution: reasonSchema }) },
  }, async (req) => {
    const r = await queryOne<{ author_id: number; status: string; source: string; source_id: string }>(ctx.db.intranet, 'SELECT author_id, status, source, source_id FROM intranet_sanction_reviews WHERE id = ?', [req.params.id]);
    if (!r) throw notFound();
    if (r.status !== 'open') throw conflict('La revisión ya fue resuelta.');
    if (Number(r.author_id) === req.principal!.userId) throw badRequest('No puedes resolver una solicitud creada por ti.');
    await execute(ctx.db.intranet, 'UPDATE intranet_sanction_reviews SET status = ?, resolution = ?, resolved_by = ?, resolved_at = UTC_TIMESTAMP(3) WHERE id = ?', [req.body.status, req.body.resolution, req.principal!.userId, req.params.id]);
    await audit(req, { action: 'sanction.review_resolve', module: 'sanctions', entityType: r.source, entityId: r.source_id, reason: req.body.resolution, after: { status: req.body.status } });
    return { ok: true, note: req.body.status === 'accepted' ? 'Para revocar efectivamente la sanción, solicita la acción "Revocar baneo" (se ejecuta mediante el recurso autorizado de FiveM).' : null };
  });

  /** Sanción o revocación ejecutada por el recurso autorizado en FiveM (nunca escribiendo directamente en las tablas de baneos). */
  app.post('/apply', {
    config: { permission: 'sanctions.create', rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: {
      tags: ['sanctions'],
      body: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('warn'), identifier: z.string().regex(/^[0-9a-f]{40}$/), serverId: z.number().int().positive(), reason: reasonSchema }),
        z.object({ kind: z.literal('kick'), identifier: z.string().regex(/^[0-9a-f]{40}$/), serverId: z.number().int().positive(), reason: reasonSchema }),
        z.object({ kind: z.literal('ban'), identifier: z.string().regex(/^[0-9a-f]{40}$/), serverId: z.number().int().positive().optional(), durationHours: z.number().int().min(0).max(87600), reason: reasonSchema }),
        z.object({ kind: z.literal('unban'), source: z.enum(['bm_bans', 'fivem_bans', 'bans']), banId: z.string().min(1).max(40), reason: reasonSchema }),
      ]),
    },
  }, async (req) => {
    const b = req.body;
    const p = req.principal!;
    if (b.kind === 'unban' && !p.permissions.includes('sanctions.revoke')) throw badRequest('No tienes permiso para revocar sanciones.');
    if (b.kind === 'ban') {
      // Evita duplicar un baneo activo sobre el mismo identifier.
      const active = await queryOne(ctx.db.fivem, `SELECT source_id FROM (${await unifiedSanctionsSql(ctx)}) u WHERE u.type = 'ban' AND u.status = 'active' AND u.target_identifier IN (?, ?)`, [b.identifier, `license:${b.identifier}`]);
      if (active) throw conflict('El jugador ya tiene un baneo activo.', 'ALREADY_BANNED');
    }
    const payload = b.kind === 'unban' ? { source: b.source, banId: b.banId, reason: b.reason, staffName: p.displayName }
      : b.kind === 'ban' ? { identifier: b.identifier, serverId: b.serverId, reason: b.reason, durationHours: b.durationHours, staffName: p.displayName }
      : { serverId: b.serverId, reason: b.reason };
    const r = await enqueueAction(ctx, p, b.kind, payload, b.reason, b.kind === 'unban' ? null : b.identifier);
    await audit(req, { action: `sanction.${b.kind}_requested`, module: 'sanctions', entityType: 'player', entityId: b.kind === 'unban' ? `${b.source}:${b.banId}` : b.identifier, reason: b.reason, after: { actionId: r.id } });
    if (b.kind === 'unban') await notifyByMinGrade(ctx, 80, { type: 'admin', title: 'Sanción revocada (solicitud)', body: `${b.source} #${b.banId}`, link: '/sanciones' });
    return r;
  });
};

export default sanctionsRoutes;
