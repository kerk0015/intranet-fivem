import { execute, likeEscape, query, queryList, queryOne } from '@intranet/database';
import { TICKET_STATUSES, paginationQuery, reasonSchema } from '@intranet/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { badRequest, notFound } from '../lib/errors.js';
import { audit } from '../lib/http.js';
import { notifyUsers } from '../lib/notify.js';
import { rangeQuery, resolveRange } from '../lib/range.js';

const idParam = z.object({ ticketId: z.string().min(1).max(60) });

const ticketsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  async function ensureMeta(ticketId: string) {
    const t = await queryOne<{ ticket_id: string; status: string; claimed_by: string | null }>(ctx.db.fivem, 'SELECT ticket_id, status, claimed_by FROM tickets WHERE ticket_id = ?', [ticketId]);
    if (!t) throw notFound('Ticket no encontrado.');
    await execute(ctx.db.intranet, 'INSERT IGNORE INTO intranet_ticket_meta (ticket_id, workflow_status) VALUES (?, ?)', [ticketId, t.status === 'closed' ? 'closed' : t.claimed_by ? 'assigned' : 'open']);
    return (await queryOne<{ workflow_status: string; priority: string; assigned_user_id: number | null; escalation_level: number }>(ctx.db.intranet, 'SELECT * FROM intranet_ticket_meta WHERE ticket_id = ?', [ticketId]))!;
  }
  async function event(ticketId: string, userId: number, kind: string, body: string | null, from: string | null, to: string | null) {
    await execute(ctx.db.intranet, 'INSERT INTO intranet_ticket_events (ticket_id, kind, body, from_value, to_value, author_id) VALUES (?,?,?,?,?,?)', [ticketId, kind, body, from, to, userId]);
  }

  app.get('/', {
    config: { permission: 'tickets.view' },
    schema: { tags: ['tickets'], querystring: paginationQuery.extend({ status: z.enum(TICKET_STATUSES).optional(), categoria: z.string().max(50).optional(), mine: z.enum(['true', 'false']).optional() }) },
  }, async (req) => {
    const { page, pageSize, q, status, categoria, mine } = req.query;
    // Los tickets viven en la BD de FiveM y la meta en la de intranet: se resuelven en dos pasos (sin JOIN entre pools).
    const metas = await query<{ ticket_id: string; workflow_status: string; priority: string; assigned_user_id: number | null; escalation_level: number }>(ctx.db.intranet,
      'SELECT ticket_id, workflow_status, priority, assigned_user_id, escalation_level FROM intranet_ticket_meta');
    const metaMap = new Map(metas.map((m) => [m.ticket_id, m]));
    const where: string[] = []; const params: unknown[] = [];
    if (q) { const like = `%${likeEscape(q)}%`; where.push('(t.ticket_id LIKE ? OR t.username LIKE ? OR t.category LIKE ?)'); params.push(like, like, like); }
    if (categoria) { where.push('t.category LIKE ?'); params.push(`%${likeEscape(categoria)}%`); }
    if (mine === 'true') {
      const ids = metas.filter((m) => Number(m.assigned_user_id) === req.principal!.userId).map((m) => m.ticket_id);
      if (!ids.length) return { items: [], total: 0, page, pageSize };
      where.push('t.ticket_id IN (?)'); params.push(ids);
    }
    if (status) {
      const withMeta = metas.filter((m) => m.workflow_status === status).map((m) => m.ticket_id);
      const noMeta = metas.map((m) => m.ticket_id);
      const botCond = status === 'closed' ? "t.status = 'closed'" : status === 'assigned' ? "t.status <> 'closed' AND t.claimed_by IS NOT NULL" : status === 'open' ? "t.status <> 'closed' AND t.claimed_by IS NULL" : '1=0';
      where.push(`((t.ticket_id IN (?)) OR (${noMeta.length ? 't.ticket_id NOT IN (?) AND ' : ''}${botCond}))`);
      params.push(withMeta.length ? withMeta : ['__none__']); if (noMeta.length) params.push(noMeta);
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = Number((await queryList<{ c: number }>(ctx.db.fivem, `SELECT COUNT(*) AS c FROM tickets t ${w}`, params))[0]?.c ?? 0);
    const rows = await queryList<Record<string, unknown>>(ctx.db.fivem, `SELECT t.ticket_id, t.user_id, t.username, t.category, t.status, t.claimed_by, t.claimed_at, t.closed_by, t.closed_at, t.created_at
      FROM tickets t ${w} ORDER BY t.created_at DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
    const assignees = await query<{ id: number; display_name: string }>(ctx.db.intranet, 'SELECT id, display_name FROM intranet_users');
    const am = new Map(assignees.map((a) => [Number(a.id), a.display_name]));
    return {
      total, page, pageSize,
      items: rows.map((r) => {
        const m = metaMap.get(String(r['ticket_id']));
        const eff = r['status'] === 'closed' ? (m?.workflow_status === 'resolved' ? 'resolved' : 'closed') : m?.workflow_status ?? (r['claimed_by'] ? 'assigned' : 'open');
        return { ...r, botStatus: r['status'], status: eff, priority: m?.priority ?? 'normal', escalationLevel: m?.escalation_level ?? 0, assignedTo: m?.assigned_user_id ? am.get(Number(m.assigned_user_id)) ?? null : null };
      }),
    };
  });

  app.get('/stats', { config: { permission: 'tickets.view' }, schema: { tags: ['tickets'], querystring: rangeQuery } }, async (req) => {
    const { from, to } = resolveRange(req.query);
    const [volume, byCategory, resolution, byStaff] = await Promise.all([
      query(ctx.db.fivem, "SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, COUNT(*) AS opened, SUM(status = 'closed') AS closed FROM tickets WHERE created_at BETWEEN ? AND ? GROUP BY day ORDER BY day", [from, to]),
      query(ctx.db.fivem, 'SELECT category, COUNT(*) AS count FROM tickets WHERE created_at BETWEEN ? AND ? GROUP BY category ORDER BY count DESC', [from, to]),
      queryOne(ctx.db.fivem, `SELECT ROUND(AVG(TIMESTAMPDIFF(MINUTE, created_at, closed_at))) AS avg_minutes, ROUND(AVG(TIMESTAMPDIFF(MINUTE, created_at, claimed_at))) AS avg_first_response_minutes,
        COUNT(*) AS closed FROM tickets WHERE closed_at IS NOT NULL AND created_at BETWEEN ? AND ?`, [from, to]),
      query(ctx.db.fivem, 'SELECT closed_by AS staff_discord_id, COUNT(*) AS closed FROM tickets WHERE closed_by IS NOT NULL AND closed_at BETWEEN ? AND ? GROUP BY closed_by ORDER BY closed DESC LIMIT 15', [from, to]),
    ]);
    const ratings = await queryOne(ctx.db.intranet, 'SELECT ROUND(AVG(rating), 2) AS avg, COUNT(rating) AS count FROM intranet_ticket_meta WHERE rating IS NOT NULL');
    const ids = byStaff.map((s) => String(s['staff_discord_id']));
    const names = ids.length ? await queryList<{ discord_id: string; display_name: string }>(ctx.db.intranet, 'SELECT discord_id, display_name FROM intranet_users WHERE discord_id IN (?)', [ids]) : [];
    return { volume, byCategory, resolution, ratings, byStaff: byStaff.map((s) => ({ ...s, name: names.find((n) => n.discord_id === s['staff_discord_id'])?.display_name ?? null })) };
  });

  app.get('/:ticketId', { config: { permission: 'tickets.view' }, schema: { tags: ['tickets'], params: idParam } }, async (req) => {
    const t = await queryOne(ctx.db.fivem, 'SELECT ticket_id, discord_channel_id, user_id, username, category, status, claimed_by, claimed_at, closed_by, closed_at, closed_reason, created_at FROM tickets WHERE ticket_id = ?', [req.params.ticketId]);
    if (!t) throw notFound('Ticket no encontrado.');
    const meta = await queryOne(ctx.db.intranet, `SELECT m.*, u.display_name AS assigned_name FROM intranet_ticket_meta m LEFT JOIN intranet_users u ON u.id = m.assigned_user_id WHERE m.ticket_id = ?`, [req.params.ticketId]);
    const events = await query(ctx.db.intranet, `SELECT e.id, e.kind, e.body, e.from_value, e.to_value, e.created_at, u.display_name AS author FROM intranet_ticket_events e
      LEFT JOIN intranet_users u ON u.id = e.author_id WHERE e.ticket_id = ? ORDER BY e.created_at`, [req.params.ticketId]);
    const points = await query(ctx.db.fivem, 'SELECT userId, username, totalPoints FROM points WHERE ticketId = ?', [String(t['discord_channel_id'] ?? '')]);
    const user = await queryOne(ctx.db.fivem, 'SELECT identifier, firstname, lastname FROM users WHERE discord_id = ? LIMIT 1', [String(t['user_id'])]);
    return { ticket: t, meta, events, points, player: user, discordIntegration: { replyAvailable: false, note: 'Responder en Discord requiere un bot con API configurada (dependencia pendiente).' } };
  });

  app.post('/:ticketId/claim', { config: { permission: 'tickets.manage' }, schema: { tags: ['tickets'], params: idParam } }, async (req) => {
    const m = await ensureMeta(req.params.ticketId);
    if (['closed', 'resolved'].includes(m.workflow_status)) throw badRequest('El ticket está cerrado.');
    await execute(ctx.db.intranet, "UPDATE intranet_ticket_meta SET assigned_user_id = ?, workflow_status = 'in_progress' WHERE ticket_id = ?", [req.principal!.userId, req.params.ticketId]);
    await event(req.params.ticketId, req.principal!.userId, 'assign', 'Reclamado', m.assigned_user_id ? String(m.assigned_user_id) : null, String(req.principal!.userId));
    await audit(req, { action: 'ticket.claim', module: 'tickets', entityType: 'ticket', entityId: req.params.ticketId });
    return { ok: true };
  });

  app.post('/:ticketId/assign', { config: { permission: 'tickets.manage' }, schema: { tags: ['tickets'], params: idParam, body: z.object({ userId: z.number().int().positive(), note: z.string().max(1000).optional() }) } }, async (req) => {
    const m = await ensureMeta(req.params.ticketId);
    const target = await queryOne<{ id: number; status: string }>(ctx.db.intranet, 'SELECT id, status FROM intranet_users WHERE id = ?', [req.body.userId]);
    if (!target || target.status !== 'active') throw badRequest('El usuario destino no está activo.');
    await execute(ctx.db.intranet, "UPDATE intranet_ticket_meta SET assigned_user_id = ?, workflow_status = 'assigned' WHERE ticket_id = ?", [req.body.userId, req.params.ticketId]);
    await event(req.params.ticketId, req.principal!.userId, m.assigned_user_id ? 'transfer' : 'assign', req.body.note ?? null, m.assigned_user_id ? String(m.assigned_user_id) : null, String(req.body.userId));
    await notifyUsers(ctx, [req.body.userId], { type: 'ticket', title: 'Ticket asignado', body: `Se te asignó el ticket ${req.params.ticketId}`, link: `/tickets/${encodeURIComponent(req.params.ticketId)}` });
    await audit(req, { action: m.assigned_user_id ? 'ticket.transfer' : 'ticket.assign', module: 'tickets', entityType: 'ticket', entityId: req.params.ticketId, after: req.body });
    return { ok: true };
  });

  app.post('/:ticketId/status', {
    config: { permission: 'tickets.manage' },
    schema: { tags: ['tickets'], params: idParam, body: z.object({ status: z.enum(TICKET_STATUSES), reason: z.string().max(1000).optional() }) },
  }, async (req) => {
    const m = await ensureMeta(req.params.ticketId);
    const s = req.body.status;
    if ((s === 'closed' || s === 'resolved') && !req.body.reason) throw badRequest('Debes indicar un motivo de cierre.');
    const reopening = ['closed', 'resolved'].includes(m.workflow_status) && !['closed', 'resolved'].includes(s);
    await execute(ctx.db.intranet, 'UPDATE intranet_ticket_meta SET workflow_status = ?, resolved_at = IF(? IN (\'resolved\',\'closed\'), UTC_TIMESTAMP(3), NULL) WHERE ticket_id = ?', [s, s, req.params.ticketId]);
    await event(req.params.ticketId, req.principal!.userId, reopening ? 'reopen' : 'status', req.body.reason ?? null, m.workflow_status, s);
    await audit(req, { action: reopening ? 'ticket.reopen' : `ticket.status_${s}`, module: 'tickets', entityType: 'ticket', entityId: req.params.ticketId, reason: req.body.reason ?? null, before: { status: m.workflow_status }, after: { status: s } });
    return { ok: true, note: s === 'closed' ? 'El canal de Discord no se cierra automáticamente (integración con bot pendiente).' : null };
  });

  app.post('/:ticketId/priority', { config: { permission: 'tickets.manage' }, schema: { tags: ['tickets'], params: idParam, body: z.object({ priority: z.enum(['low', 'normal', 'high', 'urgent']) }) } }, async (req) => {
    const m = await ensureMeta(req.params.ticketId);
    await execute(ctx.db.intranet, 'UPDATE intranet_ticket_meta SET priority = ? WHERE ticket_id = ?', [req.body.priority, req.params.ticketId]);
    await event(req.params.ticketId, req.principal!.userId, 'priority', null, m.priority, req.body.priority);
    return { ok: true };
  });

  app.post('/:ticketId/escalate', { config: { permission: 'tickets.manage' }, schema: { tags: ['tickets'], params: idParam, body: z.object({ reason: reasonSchema }) } }, async (req) => {
    const m = await ensureMeta(req.params.ticketId);
    const level = Math.min(Number(m.escalation_level) + 1, 3);
    await execute(ctx.db.intranet, "UPDATE intranet_ticket_meta SET escalation_level = ?, workflow_status = 'escalated' WHERE ticket_id = ?", [level, req.params.ticketId]);
    await event(req.params.ticketId, req.principal!.userId, 'escalate', req.body.reason, String(m.escalation_level), String(level));
    const minGrade = level >= 3 ? 90 : level === 2 ? 80 : 50;
    const { notifyByMinGrade } = await import('../lib/notify.js');
    await notifyByMinGrade(ctx, minGrade, { type: 'ticket', title: `Ticket escalado (nivel ${level})`, body: req.body.reason, link: `/tickets/${encodeURIComponent(req.params.ticketId)}` });
    await audit(req, { action: 'ticket.escalate', module: 'tickets', entityType: 'ticket', entityId: req.params.ticketId, reason: req.body.reason, after: { level } });
    return { ok: true, level };
  });

  app.post('/:ticketId/notes', { config: { permission: 'tickets.manage' }, schema: { tags: ['tickets'], params: idParam, body: z.object({ body: z.string().trim().min(2).max(5000) }) } }, async (req) => {
    await ensureMeta(req.params.ticketId);
    await event(req.params.ticketId, req.principal!.userId, 'note', req.body.body, null, null);
    return { ok: true };
  });

  app.post('/:ticketId/rating', { config: { permission: 'tickets.manage' }, schema: { tags: ['tickets'], params: idParam, body: z.object({ rating: z.number().int().min(1).max(5) }) } }, async (req) => {
    const m = await ensureMeta(req.params.ticketId);
    if (Number(m.assigned_user_id) === req.principal!.userId) throw badRequest('No puedes evaluar un ticket atendido por ti.');
    await execute(ctx.db.intranet, 'UPDATE intranet_ticket_meta SET rating = ? WHERE ticket_id = ?', [req.body.rating, req.params.ticketId]);
    await event(req.params.ticketId, req.principal!.userId, 'rating', null, null, String(req.body.rating));
    return { ok: true };
  });
};

export default ticketsRoutes;
