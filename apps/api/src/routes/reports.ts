import { execute, likeEscape, query, queryOne } from '@intranet/database';
import { REPORT_STATUSES, REPORT_STATUS_LABELS, asJson, paginationQuery } from '@intranet/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { enqueueAction } from '../lib/actions.js';
import { DISCORD_COLORS, queueDiscord } from '../lib/discord.js';
import { AppError, badRequest, conflict, notFound } from '../lib/errors.js';
import { audit } from '../lib/http.js';
import { getLivePlayer } from '../lib/live.js';
import { notifyUsers } from '../lib/notify.js';
import { hasPermission, loadPrincipal } from '../lib/principal.js';
import { addReportEvent, emitReport } from '../lib/reports.js';

const idParams = z.object({ id: z.coerce.number().int().positive() });
const reason = z.string().trim().min(5, 'El motivo debe tener al menos 5 caracteres').max(500);

interface ReportRow {
  id: number; external_key: string; external_id: number | null; reporter_identifier: string | null; reporter_name: string | null; character_name: string | null;
  reporter_server_id: number | null; category: string | null; message: string; status: (typeof REPORT_STATUSES)[number]; assigned_to: number | null;
}

/**
 * Reportes en tiempo real (origen: recurso de reportes de FiveM vía bridge).
 * Estados: pendiente → en atención → resuelto / cerrado. Respuesta y cierre se entregan en el juego por el bridge
 * y su resultado real queda en el historial (evento «delivery»).
 */
const reportsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  async function load(id: number): Promise<ReportRow> {
    const r = await queryOne<ReportRow>(ctx.db.intranet, 'SELECT * FROM intranet_reports WHERE id = ?', [id]);
    if (!r) throw notFound('Reporte no encontrado.');
    return r;
  }

  app.get('/', {
    config: { permission: 'reports.view' },
    schema: { tags: ['reports'], querystring: paginationQuery.extend({ status: z.enum([...REPORT_STATUSES, 'open']).optional(), mine: z.enum(['true', 'false']).optional(), category: z.string().max(60).optional() }) },
  }, async (req) => {
    const { page, pageSize, q, status, mine, category } = req.query;
    const where: string[] = []; const args: (string | number)[] = [];
    if (status === 'open') where.push("r.status IN ('pending','in_progress')");
    else if (status) { where.push('r.status = ?'); args.push(status); }
    if (mine === 'true') { where.push('r.assigned_to = ?'); args.push(req.principal!.userId); }
    if (category) { where.push('r.category = ?'); args.push(category); }
    if (q) { const l = `%${likeEscape(q)}%`; where.push('(r.reporter_name LIKE ? OR r.character_name LIKE ? OR r.message LIKE ?)'); args.push(l, l, l); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = await queryOne<{ n: number }>(ctx.db.intranet, `SELECT COUNT(*) AS n FROM intranet_reports r ${w}`, args);
    const items = await query(ctx.db.intranet,
      `SELECT r.id, r.reporter_identifier, r.reporter_name, r.character_name, r.reporter_server_id, r.category, r.message, r.status,
              r.assigned_to, u.display_name AS assigned_name, r.ingame_staff_name, r.created_at, r.updated_at, r.taken_at, r.closed_at
         FROM intranet_reports r LEFT JOIN intranet_users u ON u.id = r.assigned_to ${w}
        ORDER BY FIELD(r.status, 'pending', 'in_progress', 'resolved', 'closed'), r.created_at DESC LIMIT ? OFFSET ?`, [...args, pageSize, (page - 1) * pageSize]);
    const counts = await query<{ status: string; n: number }>(ctx.db.intranet, 'SELECT status, COUNT(*) AS n FROM intranet_reports GROUP BY status');
    const categories = await query<{ category: string }>(ctx.db.intranet, 'SELECT DISTINCT category FROM intranet_reports WHERE category IS NOT NULL ORDER BY category LIMIT 50');
    return {
      items, total: Number(total?.n ?? 0), page, pageSize,
      counts: Object.fromEntries(REPORT_STATUSES.map((s) => [s, Number(counts.find((c) => c.status === s)?.n ?? 0)])),
      categories: categories.map((c) => c.category),
    };
  });

  app.get('/:id', { config: { permission: 'reports.view' }, schema: { tags: ['reports'], params: idParams } }, async (req) => {
    const r = await load(req.params.id);
    const events = await query(ctx.db.intranet,
      `SELECT e.id, e.type, e.actor_label, u.display_name AS actor_name, e.body, e.data, e.created_at
         FROM intranet_report_events e LEFT JOIN intranet_users u ON u.id = e.actor_user_id WHERE e.report_id = ? ORDER BY e.created_at, e.id`, [r.id]);
    const assigned = r.assigned_to ? await queryOne<{ display_name: string }>(ctx.db.intranet, 'SELECT display_name FROM intranet_users WHERE id = ?', [r.assigned_to]) : null;
    const live = r.reporter_identifier ? await getLivePlayer(ctx, r.reporter_identifier).catch(() => null) : null;
    const history = r.reporter_identifier
      ? await query(ctx.db.intranet, 'SELECT id, status, category, created_at FROM intranet_reports WHERE reporter_identifier = ? AND id <> ? ORDER BY created_at DESC LIMIT 10', [r.reporter_identifier, r.id])
      : [];
    return {
      report: { ...r, external_key: undefined, assigned_name: assigned?.display_name ?? null, status_label: REPORT_STATUS_LABELS[r.status] },
      online: !!live, events: events.map((e) => ({ ...e, data: asJson(e.data) })), previous: history,
      canManage: hasPermission(req.principal!, 'reports.manage'),
    };
  });

  app.post('/:id/take', { config: { permission: 'reports.manage' }, schema: { tags: ['reports'], params: idParams } }, async (req) => {
    const p = req.principal!;
    const upd = await execute(ctx.db.intranet,
      `UPDATE intranet_reports SET assigned_to = ?, status = 'in_progress', taken_at = COALESCE(taken_at, UTC_TIMESTAMP(3))
        WHERE id = ? AND status IN ('pending','in_progress') AND (assigned_to IS NULL OR assigned_to = ?)`, [p.userId, req.params.id, p.userId]);
    if (!upd.affectedRows) {
      const r = await load(req.params.id);
      if (r.status === 'resolved' || r.status === 'closed') throw conflict('El reporte ya está cerrado.');
      throw conflict('Otro miembro del Staff ya tomó este reporte. Pedile que te lo transfiera.');
    }
    await addReportEvent(ctx, req.params.id, 'taken', { userId: p.userId, label: p.displayName }, null);
    await audit(req, { action: 'report.taken', module: 'reports', entityType: 'report', entityId: String(req.params.id) });
    emitReport(ctx, req.params.id, 'in_progress', 'taken');
    return { ok: true };
  });

  app.post('/:id/transfer', {
    config: { permission: 'reports.manage' },
    schema: { tags: ['reports'], params: idParams, body: z.object({ userId: z.number().int().positive(), reason }) },
  }, async (req) => {
    const p = req.principal!;
    const r = await load(req.params.id);
    if (r.status === 'resolved' || r.status === 'closed') throw conflict('El reporte ya está cerrado.');
    if (r.assigned_to === req.body.userId) throw conflict('El reporte ya está asignado a esa persona.');
    const target = await loadPrincipal(ctx, req.body.userId, false);
    if (!target || !hasPermission(target, 'reports.manage')) throw badRequest('El destinatario no puede gestionar reportes.');
    const upd = await execute(ctx.db.intranet,
      "UPDATE intranet_reports SET assigned_to = ?, status = 'in_progress', taken_at = COALESCE(taken_at, UTC_TIMESTAMP(3)) WHERE id = ? AND status IN ('pending','in_progress') AND assigned_to <=> ?",
      [req.body.userId, r.id, r.assigned_to]);
    if (!upd.affectedRows) throw conflict('El reporte cambió mientras tanto. Recarga la página.');
    await addReportEvent(ctx, r.id, 'transfer', { userId: p.userId, label: p.displayName }, req.body.reason, { from: r.assigned_to, to: req.body.userId, toName: target.displayName });
    await audit(req, { action: 'report.transferred', module: 'reports', entityType: 'report', entityId: String(r.id), reason: req.body.reason, before: { assignedTo: r.assigned_to }, after: { assignedTo: req.body.userId } });
    await notifyUsers(ctx, [req.body.userId], { type: 'info', title: `Reporte #${r.id} transferido`, body: `${p.displayName} te transfirió un reporte.`, link: `/reportes/${r.id}` });
    emitReport(ctx, r.id, 'in_progress', 'transfer');
    return { ok: true };
  });

  /** Destinatarios posibles de una transferencia. */
  app.get('/staff/assignable', { config: { permission: 'reports.manage' }, schema: { tags: ['reports'] } }, async () => {
    const rows = await query<{ id: number; display_name: string }>(ctx.db.intranet,
      "SELECT id, display_name FROM intranet_users WHERE status = 'active' ORDER BY display_name LIMIT 500");
    const out: { id: number; displayName: string }[] = [];
    for (const r of rows) {
      const pr = await loadPrincipal(ctx, Number(r.id));
      if (pr && hasPermission(pr, 'reports.manage')) out.push({ id: Number(r.id), displayName: r.display_name });
    }
    return { items: out };
  });

  app.post('/:id/reply', {
    config: { permission: 'reports.manage', rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: { tags: ['reports'], params: idParams, body: z.object({ message: z.string().trim().min(1).max(500) }) },
  }, async (req) => {
    const p = req.principal!;
    const r = await load(req.params.id);
    if (r.status === 'closed') throw conflict('El reporte está cerrado.');
    if (r.assigned_to && r.assigned_to !== p.userId) throw conflict('El reporte está asignado a otro miembro del Staff.');
    const res = await enqueueAction(ctx, p, 'report_reply', {
      externalKey: r.external_key, identifier: r.reporter_identifier && /^[a-f0-9]{40}$/.test(r.reporter_identifier) ? r.reporter_identifier : null,
      serverId: r.reporter_server_id, message: req.body.message, staffName: p.displayName,
    }, `Respuesta al reporte #${r.id}`, r.reporter_identifier, { dedicated: true });
    // El evento queda con el id de la acción: el resultado real (entregado / no entregado) se añade al recibirlo.
    await addReportEvent(ctx, r.id, 'reply', { userId: p.userId, label: p.displayName }, req.body.message, { actionId: res.id });
    if (!r.assigned_to) {
      await execute(ctx.db.intranet, "UPDATE intranet_reports SET assigned_to = ?, status = 'in_progress', taken_at = COALESCE(taken_at, UTC_TIMESTAMP(3)) WHERE id = ? AND assigned_to IS NULL", [p.userId, r.id]);
    }
    await audit(req, { action: 'report.reply', module: 'reports', entityType: 'report', entityId: String(r.id), after: { actionId: res.id } });
    emitReport(ctx, r.id, r.status === 'pending' ? 'in_progress' : r.status, 'reply');
    return { ok: true, actionId: res.id, status: 'pending' };
  });

  app.post('/:id/note', {
    config: { permission: 'reports.manage' },
    schema: { tags: ['reports'], params: idParams, body: z.object({ body: z.string().trim().min(1).max(2000) }) },
  }, async (req) => {
    await load(req.params.id);
    await addReportEvent(ctx, req.params.id, 'note', { userId: req.principal!.userId, label: req.principal!.displayName }, req.body.body);
    emitReport(ctx, req.params.id, '', 'note');
    return { ok: true };
  });

  app.post('/:id/status', {
    config: { permission: 'reports.manage' },
    schema: { tags: ['reports'], params: idParams, body: z.object({ status: z.enum(['resolved', 'closed', 'pending']), reason, notifyInGame: z.boolean().default(true) }) },
  }, async (req) => {
    const p = req.principal!;
    const r = await load(req.params.id);
    const to = req.body.status;
    if (r.status === to) throw conflict('El reporte ya tiene ese estado.');
    if (to === 'pending' && !(r.status === 'resolved' || r.status === 'closed')) throw conflict('Solo se pueden reabrir reportes resueltos o cerrados.');
    if (to !== 'pending' && r.assigned_to && r.assigned_to !== p.userId && !hasPermission(p, 'staff.manage')) throw conflict('El reporte está asignado a otro miembro del Staff.');
    const upd = to === 'pending'
      ? await execute(ctx.db.intranet, "UPDATE intranet_reports SET status = 'pending', assigned_to = NULL, closed_at = NULL, closed_by = NULL, close_reason = NULL WHERE id = ? AND status = ?", [r.id, r.status])
      : await execute(ctx.db.intranet, 'UPDATE intranet_reports SET status = ?, closed_at = UTC_TIMESTAMP(3), closed_by = ?, close_reason = ? WHERE id = ? AND status = ?', [to, p.userId, req.body.reason, r.id, r.status]);
    if (!upd.affectedRows) throw conflict('El reporte cambió mientras tanto. Recarga la página.');

    let actionId: string | null = null; let ingameNote: string | null = null;
    if (to !== 'pending' && req.body.notifyInGame) {
      try {
        const res = await enqueueAction(ctx, p, 'report_close', {
          externalKey: r.external_key, identifier: r.reporter_identifier && /^[a-f0-9]{40}$/.test(r.reporter_identifier) ? r.reporter_identifier : null,
          serverId: r.reporter_server_id, staffName: p.displayName, reason: req.body.reason,
        }, `Cierre del reporte #${r.id}`, r.reporter_identifier, { dedicated: true });
        actionId = res.id;
      } catch (err) {
        // El cierre en la intranet ya es válido; se informa que no se pudo avisar en el juego (nunca se simula).
        ingameNote = err instanceof AppError ? err.message : 'No se pudo avisar en el juego';
      }
    }
    await addReportEvent(ctx, r.id, to === 'pending' ? 'reopened' : 'closed', { userId: p.userId, label: p.displayName }, req.body.reason, { status: to, actionId, ingameNote });
    await audit(req, { action: `report.${to === 'pending' ? 'reopened' : to}`, module: 'reports', entityType: 'report', entityId: String(r.id), reason: req.body.reason, before: { status: r.status }, after: { status: to, actionId } });
    if (to !== 'pending') {
      await queueDiscord(ctx, 'reports', `report:${r.external_key}:${to}:${Date.now()}`, {
        title: `Reporte #${r.id} ${to === 'resolved' ? 'resuelto' : 'cerrado'}`, color: to === 'resolved' ? DISCORD_COLORS.success : DISCORD_COLORS.neutral,
        fields: [{ name: 'Staff', value: p.displayName, inline: true }, { name: 'Jugador', value: r.reporter_name ?? '—', inline: true }, { name: 'Motivo', value: req.body.reason }],
      });
    }
    emitReport(ctx, r.id, to, 'status');
    return { ok: true, actionId, ingameNote };
  });
};

export default reportsRoutes;
