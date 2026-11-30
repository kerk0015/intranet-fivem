import { execute, likeEscape, query, queryList, queryOne } from '@intranet/database';
import { NOTIFICATION_TYPES, paginationQuery, reasonSchema } from '@intranet/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { audit } from '../lib/http.js';
import { notifyDepartment, notifyByMinGrade, notifyUsers } from '../lib/notify.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });
const gradeValue = z.number().int().refine((g) => [0, 30, 50, 80, 90, 100].includes(g), 'Grado no válido');

/** Notificaciones, comunicados, tareas, calendario, documentación, expedientes, sugerencias y postulaciones. */
const corporateRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  // ── Notificaciones ────────────────────────────────────────────────────────────────
  app.get('/notifications', { schema: { tags: ['notifications'], querystring: z.object({ unread: z.enum(['true', 'false']).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) }) } }, async (req) => {
    const items = await query(ctx.db.intranet, `SELECT id, type, title, body, link, read_at, created_at FROM intranet_notifications WHERE user_id = ? ${req.query.unread === 'true' ? 'AND read_at IS NULL' : ''} ORDER BY created_at DESC LIMIT ?`, [req.principal!.userId, req.query.limit]);
    const unread = await queryOne<{ c: number }>(ctx.db.intranet, 'SELECT COUNT(*) AS c FROM intranet_notifications WHERE user_id = ? AND read_at IS NULL', [req.principal!.userId]);
    return { items, unread: Number(unread?.c ?? 0) };
  });
  app.post('/notifications/read', { schema: { tags: ['notifications'], body: z.object({ ids: z.array(z.number().int().positive()).max(500).optional() }) } }, async (req) => {
    if (req.body.ids?.length) await ctx.db.intranet.query('UPDATE intranet_notifications SET read_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND id IN (?) AND read_at IS NULL', [req.principal!.userId, req.body.ids]);
    else await execute(ctx.db.intranet, 'UPDATE intranet_notifications SET read_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND read_at IS NULL', [req.principal!.userId]);
    return { ok: true };
  });
  app.get('/notifications/preferences', { schema: { tags: ['notifications'] } }, async (req) => {
    const rows = await query<{ type: string; in_app: number; toast: number }>(ctx.db.intranet, 'SELECT type, in_app, toast FROM intranet_notification_preferences WHERE user_id = ?', [req.principal!.userId]);
    return NOTIFICATION_TYPES.map((t) => { const r = rows.find((x) => x.type === t); return { type: t, inApp: r ? r.in_app === 1 : true, toast: r ? r.toast === 1 : true }; });
  });
  app.put('/notifications/preferences', { schema: { tags: ['notifications'], body: z.object({ preferences: z.array(z.object({ type: z.enum(NOTIFICATION_TYPES), inApp: z.boolean(), toast: z.boolean() })).max(20) }) } }, async (req) => {
    for (const p of req.body.preferences) {
      // Las alertas de seguridad no pueden desactivarse.
      const inApp = p.type === 'security' ? true : p.inApp;
      await execute(ctx.db.intranet, `INSERT INTO intranet_notification_preferences (user_id, type, in_app, toast) VALUES (?,?,?,?)
        ON DUPLICATE KEY UPDATE in_app = VALUES(in_app), toast = VALUES(toast)`, [req.principal!.userId, p.type, inApp ? 1 : 0, p.toast ? 1 : 0]);
    }
    return { ok: true };
  });

  // ── Comunicados ───────────────────────────────────────────────────────────────────
  const visibleAnnouncements = `a.archived_at IS NULL AND (a.audience = 'all' OR (a.audience = 'min_grade' AND a.min_grade <= ?)
    OR (a.audience = 'department' AND a.department_id IN (SELECT department_id FROM intranet_department_members WHERE user_id = ?)))`;
  app.get('/announcements', { config: { permission: 'announcements.view' }, schema: { tags: ['announcements'] } }, async (req) => {
    const p = req.principal!;
    return query(ctx.db.intranet, `SELECT a.id, a.title, a.body, a.priority, a.is_direction, a.audience, a.department_id, a.min_grade, a.requires_ack, a.published_at,
        u.display_name AS author, d.name AS department, r.read_at, r.acknowledged_at,
        (SELECT COUNT(*) FROM intranet_announcement_reads rr WHERE rr.announcement_id = a.id AND rr.acknowledged_at IS NOT NULL) AS ack_count
      FROM intranet_announcements a LEFT JOIN intranet_users u ON u.id = a.author_id LEFT JOIN intranet_departments d ON d.id = a.department_id
      LEFT JOIN intranet_announcement_reads r ON r.announcement_id = a.id AND r.user_id = ?
      WHERE ${visibleAnnouncements} ORDER BY a.published_at DESC LIMIT 100`, [p.userId, p.grade, p.userId]);
  });
  app.get('/announcements/pending-ack', { config: { permission: 'announcements.view' }, schema: { tags: ['announcements'] } }, async (req) => {
    const p = req.principal!;
    return query(ctx.db.intranet, `SELECT a.id, a.title, a.body, a.priority, a.is_direction, a.published_at FROM intranet_announcements a
      LEFT JOIN intranet_announcement_reads r ON r.announcement_id = a.id AND r.user_id = ?
      WHERE a.requires_ack = 1 AND r.acknowledged_at IS NULL AND ${visibleAnnouncements} ORDER BY a.published_at`, [p.userId, p.grade, p.userId]);
  });
  app.post('/announcements', {
    config: { permission: 'announcements.publish' },
    schema: { tags: ['announcements'], body: z.object({ title: z.string().trim().min(3).max(150), body: z.string().trim().min(5).max(20000), priority: z.enum(['low', 'normal', 'high', 'critical']), isDirection: z.boolean().default(false), audience: z.enum(['all', 'department', 'min_grade']), departmentId: z.number().int().positive().nullable().default(null), minGrade: gradeValue.nullable().default(null), requiresAck: z.boolean().default(false) }) },
  }, async (req) => {
    const b = req.body;
    if (b.isDirection && !req.principal!.permissions.includes('announcements.publish_direction')) throw forbidden('No puedes publicar comunicados de Dirección.');
    if (b.audience === 'department' && !b.departmentId) throw badRequest('Selecciona un departamento.');
    if (b.audience === 'min_grade' && b.minGrade === null) throw badRequest('Indica el grado mínimo.');
    const r = await execute(ctx.db.intranet, `INSERT INTO intranet_announcements (title, body, priority, is_direction, audience, department_id, min_grade, requires_ack, author_id) VALUES (?,?,?,?,?,?,?,?,?)`,
      [b.title, b.body, b.priority, b.isDirection ? 1 : 0, b.audience, b.audience === 'department' ? b.departmentId : null, b.audience === 'min_grade' ? b.minGrade : null, b.requiresAck ? 1 : 0, req.principal!.userId]);
    const n = { type: (b.isDirection ? 'direction' : 'info') as 'direction' | 'info', title: b.isDirection ? `Nuevo comunicado de Dirección: ${b.title}` : `Nuevo comunicado: ${b.title}`, link: '/comunicados' };
    if (b.audience === 'department') await notifyDepartment(ctx, b.departmentId!, n);
    else await notifyByMinGrade(ctx, b.audience === 'min_grade' ? b.minGrade! : 1, n);
    await audit(req, { action: 'announcement.publish', module: 'announcements', entityType: 'announcement', entityId: r.insertId, after: { title: b.title, audience: b.audience, requiresAck: b.requiresAck } });
    return { id: r.insertId };
  });
  app.post('/announcements/:id/read', { config: { permission: 'announcements.view' }, schema: { tags: ['announcements'], params: idParam, body: z.object({ acknowledge: z.boolean().default(false) }) } }, async (req) => {
    await execute(ctx.db.intranet, `INSERT INTO intranet_announcement_reads (announcement_id, user_id, acknowledged_at) VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE acknowledged_at = COALESCE(acknowledged_at, VALUES(acknowledged_at))`, [req.params.id, req.principal!.userId, req.body.acknowledge ? new Date() : null]);
    return { ok: true };
  });
  app.get('/announcements/:id/reads', { config: { permission: 'announcements.publish' }, schema: { tags: ['announcements'], params: idParam } }, async (req) =>
    query(ctx.db.intranet, 'SELECT u.display_name, r.read_at, r.acknowledged_at FROM intranet_announcement_reads r JOIN intranet_users u ON u.id = r.user_id WHERE r.announcement_id = ? ORDER BY r.read_at', [req.params.id]));
  app.post('/announcements/:id/archive', { config: { permission: 'announcements.publish' }, schema: { tags: ['announcements'], params: idParam, body: z.object({ reason: reasonSchema }) } }, async (req) => {
    await execute(ctx.db.intranet, 'UPDATE intranet_announcements SET archived_at = UTC_TIMESTAMP(3) WHERE id = ?', [req.params.id]);
    await audit(req, { action: 'announcement.archive', module: 'announcements', entityType: 'announcement', entityId: req.params.id, reason: req.body.reason });
    return { ok: true };
  });

  // ── Tareas (Kanban) ───────────────────────────────────────────────────────────────
  const taskBody = z.object({ title: z.string().trim().min(3).max(150), description: z.string().max(10000).nullable().default(null), priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'), assigneeId: z.number().int().positive().nullable().default(null), departmentId: z.number().int().positive().nullable().default(null), dueAt: z.string().datetime().nullable().default(null) });
  app.get('/tasks', { config: { permission: 'tasks.view' }, schema: { tags: ['tasks'], querystring: z.object({ assignee: z.enum(['me', 'all']).default('all'), departmentId: z.coerce.number().int().optional() }) } }, async (req) => {
    const where: string[] = []; const params: unknown[] = [];
    if (req.query.assignee === 'me') { where.push('t.assignee_id = ?'); params.push(req.principal!.userId); }
    if (req.query.departmentId) { where.push('t.department_id = ?'); params.push(req.query.departmentId); }
    return queryList(ctx.db.intranet, `SELECT t.*, a.display_name AS assignee, c.display_name AS creator, d.name AS department,
      (SELECT COUNT(*) FROM intranet_task_comments tc WHERE tc.task_id = t.id) AS comments
      FROM intranet_tasks t LEFT JOIN intranet_users a ON a.id = t.assignee_id LEFT JOIN intranet_users c ON c.id = t.created_by LEFT JOIN intranet_departments d ON d.id = t.department_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY FIELD(t.status, 'todo','in_progress','review','done'), t.position, t.id LIMIT 500`, params);
  });
  app.post('/tasks', { config: { permission: 'tasks.manage' }, schema: { tags: ['tasks'], body: taskBody } }, async (req) => {
    const b = req.body;
    const r = await execute(ctx.db.intranet, 'INSERT INTO intranet_tasks (title, description, priority, assignee_id, department_id, due_at, created_by) VALUES (?,?,?,?,?,?,?)',
      [b.title, b.description, b.priority, b.assigneeId, b.departmentId, b.dueAt ? new Date(b.dueAt) : null, req.principal!.userId]);
    if (b.assigneeId && b.assigneeId !== req.principal!.userId) await notifyUsers(ctx, [b.assigneeId], { type: 'admin', title: 'Nueva tarea asignada', body: b.title, link: '/tareas' });
    await audit(req, { action: 'task.create', module: 'tasks', entityType: 'task', entityId: r.insertId, after: { title: b.title, assigneeId: b.assigneeId } });
    return { id: r.insertId };
  });
  app.patch('/tasks/:id', {
    config: { permission: 'tasks.view' },
    // Esquema sin valores por defecto: un PATCH solo modifica los campos enviados.
    schema: { tags: ['tasks'], params: idParam, body: z.object({
      title: z.string().trim().min(3).max(150).optional(), description: z.string().max(10000).nullable().optional(),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(), assigneeId: z.number().int().positive().nullable().optional(),
      departmentId: z.number().int().positive().nullable().optional(), dueAt: z.string().datetime().nullable().optional(),
      status: z.enum(['todo', 'in_progress', 'review', 'done']).optional(), progress: z.number().int().min(0).max(100).optional(), position: z.number().int().min(0).max(100000).optional(),
    }).strict() },
  }, async (req) => {
    const t = await queryOne<{ assignee_id: number | null; created_by: number; status: string }>(ctx.db.intranet, 'SELECT assignee_id, created_by, status FROM intranet_tasks WHERE id = ?', [req.params.id]);
    if (!t) throw notFound();
    const p = req.principal!;
    const isAssignee = Number(t.assignee_id) === p.userId;
    const canManage = p.permissions.includes('tasks.manage');
    // Protección IDOR: el asignado solo puede mover estado/progreso de su propia tarea.
    const keys = Object.keys(req.body).filter((k) => (req.body as Record<string, unknown>)[k] !== undefined);
    if (!canManage && !(isAssignee && keys.every((k) => ['status', 'progress', 'position'].includes(k)))) throw forbidden();
    const map: Record<string, string> = { title: 'title', description: 'description', priority: 'priority', assigneeId: 'assignee_id', departmentId: 'department_id', dueAt: 'due_at', status: 'status', progress: 'progress', position: 'position' };
    const sets: string[] = []; const vals: (string | number | Date | null)[] = [];
    for (const [k, v] of Object.entries(req.body)) {
      if (!(k in map) || v === undefined) continue;
      sets.push(`${map[k]} = ?`); vals.push(k === 'dueAt' && v ? new Date(v as string) : (v as string | number | null));
    }
    if (req.body.status === 'done') sets.push('completed_at = UTC_TIMESTAMP(3), progress = 100');
    if (!sets.length) return { ok: true };
    await execute(ctx.db.intranet, `UPDATE intranet_tasks SET ${sets.join(', ')} WHERE id = ?`, [...vals, req.params.id]);
    if (req.body.assigneeId && req.body.assigneeId !== t.assignee_id) await notifyUsers(ctx, [req.body.assigneeId], { type: 'admin', title: 'Tarea asignada', link: '/tareas' });
    await audit(req, { action: 'task.update', module: 'tasks', entityType: 'task', entityId: req.params.id, before: { status: t.status }, after: req.body });
    return { ok: true };
  });
  app.get('/tasks/:id/comments', { config: { permission: 'tasks.view' }, schema: { tags: ['tasks'], params: idParam } }, async (req) =>
    query(ctx.db.intranet, 'SELECT c.id, c.body, c.created_at, u.display_name AS author FROM intranet_task_comments c LEFT JOIN intranet_users u ON u.id = c.author_id WHERE c.task_id = ? ORDER BY c.created_at', [req.params.id]));
  app.post('/tasks/:id/comments', { config: { permission: 'tasks.view' }, schema: { tags: ['tasks'], params: idParam, body: z.object({ body: z.string().trim().min(1).max(5000) }) } }, async (req) => {
    const t = await queryOne(ctx.db.intranet, 'SELECT id FROM intranet_tasks WHERE id = ?', [req.params.id]);
    if (!t) throw notFound();
    const r = await execute(ctx.db.intranet, 'INSERT INTO intranet_task_comments (task_id, author_id, body) VALUES (?,?,?)', [req.params.id, req.principal!.userId, req.body.body]);
    return { id: r.insertId };
  });

  // ── Calendario / reuniones / eventos ──────────────────────────────────────────────
  const eventBody = z.object({ title: z.string().trim().min(3).max(150), description: z.string().max(10000).nullable().default(null), type: z.enum(['meeting', 'ic_event', 'training', 'evaluation', 'absence', 'activity']), startsAt: z.string().datetime(), endsAt: z.string().datetime().nullable().default(null), allDay: z.boolean().default(false), location: z.string().max(150).nullable().default(null), departmentId: z.number().int().positive().nullable().default(null), attendeeIds: z.array(z.number().int().positive()).max(200).default([]) });
  app.get('/calendar', { config: { permission: 'calendar.view' }, schema: { tags: ['calendar'], querystring: z.object({ from: z.string().datetime(), to: z.string().datetime(), type: z.string().max(20).optional() }) } }, async (req) => {
    const from = new Date(req.query.from); const to = new Date(req.query.to);
    if (to.getTime() - from.getTime() > 120 * 86400_000) throw badRequest('Rango máximo: 120 días.');
    const events = await query(ctx.db.intranet, `SELECT e.id, e.title, e.description, e.type, e.starts_at, e.ends_at, e.all_day, e.location, e.department_id, e.minutes IS NOT NULL AS has_minutes,
        u.display_name AS creator, d.name AS department, (SELECT response FROM intranet_calendar_attendees a WHERE a.event_id = e.id AND a.user_id = ?) AS my_response
      FROM intranet_calendar_events e LEFT JOIN intranet_users u ON u.id = e.created_by LEFT JOIN intranet_departments d ON d.id = e.department_id
      WHERE e.starts_at < ? AND COALESCE(e.ends_at, e.starts_at) >= ? ${req.query.type ? 'AND e.type = ?' : ''} ORDER BY e.starts_at`,
      req.query.type ? [req.principal!.userId, to, from, req.query.type] : [req.principal!.userId, to, from]);
    // Fuentes derivadas (solo lectura): vencimientos de mafias y licencias aprobadas del Staff.
    const mafias = await query(ctx.db.fivem, 'SELECT id, name, expiration_date FROM mrv_mafias WHERE expiration_date BETWEEN ? AND ?', [from, to]);
    const leaves = await query(ctx.db.intranet, `SELECT l.id, l.type, l.starts_on, l.ends_on, u.display_name FROM intranet_staff_leaves l JOIN intranet_users u ON u.id = l.user_id
      WHERE l.status = 'approved' AND l.starts_on <= ? AND l.ends_on >= ?`, [to, from]);
    return { events, mafiaExpirations: mafias, leaves };
  });
  app.post('/calendar', { config: { permission: 'calendar.manage' }, schema: { tags: ['calendar'], body: eventBody } }, async (req) => {
    const b = req.body;
    if (b.endsAt && new Date(b.endsAt) < new Date(b.startsAt)) throw badRequest('La fecha de fin es anterior al inicio.');
    const r = await execute(ctx.db.intranet, 'INSERT INTO intranet_calendar_events (title, description, type, starts_at, ends_at, all_day, location, department_id, created_by) VALUES (?,?,?,?,?,?,?,?,?)',
      [b.title, b.description, b.type, new Date(b.startsAt), b.endsAt ? new Date(b.endsAt) : null, b.allDay ? 1 : 0, b.location, b.departmentId, req.principal!.userId]);
    for (const a of b.attendeeIds) await execute(ctx.db.intranet, 'INSERT IGNORE INTO intranet_calendar_attendees (event_id, user_id) VALUES (?,?)', [r.insertId, a]);
    if (b.attendeeIds.length) await notifyUsers(ctx, b.attendeeIds, { type: 'event', title: `Nuevo evento: ${b.title}`, body: new Date(b.startsAt).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }), link: '/calendario' });
    await audit(req, { action: 'calendar.create', module: 'calendar', entityType: 'event', entityId: r.insertId, after: { title: b.title, type: b.type } });
    return { id: r.insertId };
  });
  app.patch('/calendar/:id', { config: { permission: 'calendar.manage' }, schema: { tags: ['calendar'], params: idParam, body: z.object({ minutes: z.string().max(50000).nullable().optional(), title: z.string().trim().min(3).max(150).optional(), startsAt: z.string().datetime().optional(), endsAt: z.string().datetime().nullable().optional() }) } }, async (req) => {
    const e = await queryOne(ctx.db.intranet, 'SELECT id FROM intranet_calendar_events WHERE id = ?', [req.params.id]);
    if (!e) throw notFound();
    await execute(ctx.db.intranet, 'UPDATE intranet_calendar_events SET minutes = COALESCE(?, minutes), title = COALESCE(?, title), starts_at = COALESCE(?, starts_at), ends_at = IF(?, ?, ends_at) WHERE id = ?',
      [req.body.minutes ?? null, req.body.title ?? null, req.body.startsAt ? new Date(req.body.startsAt) : null, req.body.endsAt !== undefined ? 1 : 0, req.body.endsAt ? new Date(req.body.endsAt) : null, req.params.id]);
    await audit(req, { action: 'calendar.update', module: 'calendar', entityType: 'event', entityId: req.params.id });
    return { ok: true };
  });
  app.get('/calendar/:id', { config: { permission: 'calendar.view' }, schema: { tags: ['calendar'], params: idParam } }, async (req) => {
    const e = await queryOne(ctx.db.intranet, 'SELECT e.*, u.display_name AS creator FROM intranet_calendar_events e LEFT JOIN intranet_users u ON u.id = e.created_by WHERE e.id = ?', [req.params.id]);
    if (!e) throw notFound();
    const attendees = await query(ctx.db.intranet, 'SELECT u.id, u.display_name, a.response FROM intranet_calendar_attendees a JOIN intranet_users u ON u.id = a.user_id WHERE a.event_id = ?', [req.params.id]);
    return { ...e, attendees };
  });
  app.post('/calendar/:id/respond', { config: { permission: 'calendar.view' }, schema: { tags: ['calendar'], params: idParam, body: z.object({ response: z.enum(['accepted', 'declined']) }) } }, async (req) => {
    const r = await execute(ctx.db.intranet, 'UPDATE intranet_calendar_attendees SET response = ? WHERE event_id = ? AND user_id = ?', [req.body.response, req.params.id, req.principal!.userId]);
    if (!r.affectedRows) throw notFound('No estás invitado a este evento.');
    return { ok: true };
  });
  app.delete('/calendar/:id', { config: { permission: 'calendar.manage' }, schema: { tags: ['calendar'], params: idParam, body: z.object({ reason: reasonSchema }) } }, async (req) => {
    const r = await execute(ctx.db.intranet, 'DELETE FROM intranet_calendar_events WHERE id = ?', [req.params.id]);
    if (!r.affectedRows) throw notFound();
    await audit(req, { action: 'calendar.delete', module: 'calendar', entityType: 'event', entityId: req.params.id, reason: req.body.reason });
    return { ok: true };
  });

  // ── Documentación con versiones ───────────────────────────────────────────────────
  const CATS = ['manual', 'regulation', 'protocol', 'procedure', 'department', 'other'] as const;
  app.get('/documents', { config: { permission: 'documents.view' }, schema: { tags: ['documents'], querystring: z.object({ categoria: z.enum(CATS).optional(), q: z.string().max(80).optional() }) } }, async (req) => {
    const params: unknown[] = [req.principal!.grade];
    let extra = '';
    if (req.query.categoria) { extra += ' AND d.category = ?'; params.push(req.query.categoria); }
    if (req.query.q) { extra += ' AND d.title LIKE ?'; params.push(`%${likeEscape(req.query.q)}%`); }
    return queryList(ctx.db.intranet, `SELECT d.id, d.slug, d.title, d.category, d.current_version, d.min_grade_read, d.min_grade_edit, d.updated_at, dep.name AS department, u.display_name AS author
      FROM intranet_documents d LEFT JOIN intranet_departments dep ON dep.id = d.department_id LEFT JOIN intranet_users u ON u.id = d.created_by
      WHERE d.archived = 0 AND d.min_grade_read <= ? ${extra} ORDER BY d.category, d.title`, params);
  });
  app.get('/documents/:id', { config: { permission: 'documents.view' }, schema: { tags: ['documents'], params: idParam, querystring: z.object({ version: z.coerce.number().int().positive().optional() }) } }, async (req) => {
    const d = await queryOne<{ id: number; current_version: number; min_grade_read: number; min_grade_edit: number }>(ctx.db.intranet, 'SELECT * FROM intranet_documents WHERE id = ? AND archived = 0', [req.params.id]);
    if (!d || d.min_grade_read > req.principal!.grade) throw notFound('Documento no encontrado.');
    const v = await queryOne(ctx.db.intranet, 'SELECT v.version, v.body, v.change_note, v.created_at, u.display_name AS author FROM intranet_document_versions v LEFT JOIN intranet_users u ON u.id = v.author_id WHERE v.document_id = ? AND v.version = ?', [d.id, req.query.version ?? d.current_version]);
    const versions = await query(ctx.db.intranet, 'SELECT v.version, v.change_note, v.created_at, u.display_name AS author FROM intranet_document_versions v LEFT JOIN intranet_users u ON u.id = v.author_id WHERE v.document_id = ? ORDER BY v.version DESC', [d.id]);
    return { ...d, content: v, versions, canEdit: req.principal!.permissions.includes('documents.manage') && d.min_grade_edit <= req.principal!.grade };
  });
  app.post('/documents', {
    config: { permission: 'documents.manage' },
    schema: { tags: ['documents'], body: z.object({ title: z.string().trim().min(3).max(150), category: z.enum(CATS), departmentId: z.number().int().positive().nullable().default(null), minGradeRead: gradeValue.default(30), minGradeEdit: gradeValue.default(80), body: z.string().min(1).max(500000) }) },
  }, async (req) => {
    const b = req.body;
    if (b.minGradeEdit > req.principal!.grade || b.minGradeRead > req.principal!.grade) throw badRequest('Los grados de lectura/edición no pueden superar el tuyo.');
    const slug = `${b.title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100)}-${Date.now().toString(36)}`;
    const r = await execute(ctx.db.intranet, 'INSERT INTO intranet_documents (slug, title, category, department_id, min_grade_read, min_grade_edit, created_by) VALUES (?,?,?,?,?,?,?)',
      [slug, b.title, b.category, b.departmentId, b.minGradeRead, b.minGradeEdit, req.principal!.userId]);
    await execute(ctx.db.intranet, "INSERT INTO intranet_document_versions (document_id, version, body, change_note, author_id) VALUES (?, 1, ?, 'Versión inicial', ?)", [r.insertId, b.body, req.principal!.userId]);
    await audit(req, { action: 'document.create', module: 'documents', entityType: 'document', entityId: r.insertId, after: { title: b.title, category: b.category } });
    return { id: r.insertId };
  });
  app.post('/documents/:id/versions', { config: { permission: 'documents.manage' }, schema: { tags: ['documents'], params: idParam, body: z.object({ body: z.string().min(1).max(500000), changeNote: z.string().trim().min(3).max(255), expectedVersion: z.number().int().positive() }) } }, async (req) => {
    const d = await queryOne<{ current_version: number; min_grade_edit: number }>(ctx.db.intranet, 'SELECT current_version, min_grade_edit FROM intranet_documents WHERE id = ? AND archived = 0', [req.params.id]);
    if (!d) throw notFound();
    if (d.min_grade_edit > req.principal!.grade) throw forbidden('No tienes permiso para editar este documento.');
    if (d.current_version !== req.body.expectedVersion) throw conflict('El documento fue modificado por otra persona. Recarga antes de guardar.', 'VERSION_CONFLICT');
    const next = d.current_version + 1;
    await execute(ctx.db.intranet, 'INSERT INTO intranet_document_versions (document_id, version, body, change_note, author_id) VALUES (?,?,?,?,?)', [req.params.id, next, req.body.body, req.body.changeNote, req.principal!.userId]);
    await execute(ctx.db.intranet, 'UPDATE intranet_documents SET current_version = ? WHERE id = ? AND current_version = ?', [next, req.params.id, d.current_version]);
    await audit(req, { action: 'document.new_version', module: 'documents', entityType: 'document', entityId: req.params.id, after: { version: next, changeNote: req.body.changeNote } });
    return { version: next };
  });

  // ── Expedientes ───────────────────────────────────────────────────────────────────
  app.get('/cases', { config: { permission: 'cases.view' }, schema: { tags: ['cases'], querystring: z.object({ status: z.enum(['open', 'investigating', 'resolved', 'archived']).optional() }) } }, async (req) =>
    queryList(ctx.db.intranet, `SELECT c.id, c.title, c.subject_identifier, c.subject_user_id, c.status, c.confidential, c.created_at, c.updated_at, a.display_name AS assignee, u.display_name AS creator
      FROM intranet_cases c LEFT JOIN intranet_users a ON a.id = c.assignee_id LEFT JOIN intranet_users u ON u.id = c.created_by
      WHERE (c.confidential = 0 OR ? OR c.created_by = ? OR c.assignee_id = ?) ${req.query.status ? 'AND c.status = ?' : ''} ORDER BY c.updated_at DESC LIMIT 300`,
      [req.principal!.permissions.includes('cases.manage') ? 1 : 0, req.principal!.userId, req.principal!.userId, ...(req.query.status ? [req.query.status] : [])]));
  app.get('/cases/:id', { config: { permission: 'cases.view' }, schema: { tags: ['cases'], params: idParam } }, async (req) => {
    const c = await queryOne<{ confidential: number; created_by: number; assignee_id: number | null }>(ctx.db.intranet, 'SELECT * FROM intranet_cases WHERE id = ?', [req.params.id]);
    const p = req.principal!;
    if (!c || (c.confidential === 1 && !p.permissions.includes('cases.manage') && Number(c.created_by) !== p.userId && Number(c.assignee_id) !== p.userId)) throw notFound();
    const entries = await query(ctx.db.intranet, 'SELECT e.id, e.body, e.created_at, u.display_name AS author FROM intranet_case_entries e LEFT JOIN intranet_users u ON u.id = e.author_id WHERE e.case_id = ? ORDER BY e.created_at', [req.params.id]);
    return { ...c, entries };
  });
  app.post('/cases', { config: { permission: 'cases.manage' }, schema: { tags: ['cases'], body: z.object({ title: z.string().trim().min(3).max(150), summary: z.string().trim().min(5).max(10000), subjectIdentifier: z.string().regex(/^[0-9a-f]{40}$/).nullable().default(null), subjectUserId: z.number().int().positive().nullable().default(null), assigneeId: z.number().int().positive().nullable().default(null), confidential: z.boolean().default(true) }) } }, async (req) => {
    const b = req.body;
    const r = await execute(ctx.db.intranet, 'INSERT INTO intranet_cases (title, summary, subject_identifier, subject_user_id, assignee_id, confidential, created_by) VALUES (?,?,?,?,?,?,?)',
      [b.title, b.summary, b.subjectIdentifier, b.subjectUserId, b.assigneeId, b.confidential ? 1 : 0, req.principal!.userId]);
    if (b.assigneeId) await notifyUsers(ctx, [b.assigneeId], { type: 'admin', title: 'Expediente asignado', body: b.title, link: `/expedientes/${r.insertId}` });
    await audit(req, { action: 'case.create', module: 'cases', entityType: 'case', entityId: r.insertId, after: { title: b.title } });
    return { id: r.insertId };
  });
  app.post('/cases/:id/entries', { config: { permission: 'cases.view' }, schema: { tags: ['cases'], params: idParam, body: z.object({ body: z.string().trim().min(2).max(10000) }) } }, async (req) => {
    const c = await queryOne<{ created_by: number; assignee_id: number | null }>(ctx.db.intranet, 'SELECT created_by, assignee_id FROM intranet_cases WHERE id = ?', [req.params.id]);
    const p = req.principal!;
    if (!c || (!p.permissions.includes('cases.manage') && Number(c.created_by) !== p.userId && Number(c.assignee_id) !== p.userId)) throw notFound();
    const r = await execute(ctx.db.intranet, 'INSERT INTO intranet_case_entries (case_id, author_id, body) VALUES (?,?,?)', [req.params.id, p.userId, req.body.body]);
    await execute(ctx.db.intranet, 'UPDATE intranet_cases SET updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [req.params.id]);
    return { id: r.insertId };
  });
  app.patch('/cases/:id', { config: { permission: 'cases.manage' }, schema: { tags: ['cases'], params: idParam, body: z.object({ status: z.enum(['open', 'investigating', 'resolved', 'archived']), reason: reasonSchema }) } }, async (req) => {
    const r = await execute(ctx.db.intranet, 'UPDATE intranet_cases SET status = ? WHERE id = ?', [req.body.status, req.params.id]);
    if (!r.affectedRows) throw notFound();
    await audit(req, { action: 'case.status', module: 'cases', entityType: 'case', entityId: req.params.id, reason: req.body.reason, after: { status: req.body.status } });
    return { ok: true };
  });

  // ── Sugerencias y postulaciones (tablas del bot de Discord en la BD de FiveM) ───────
  app.get('/suggestions', { config: { permission: 'suggestions.view' }, schema: { tags: ['suggestions'], querystring: paginationQuery.extend({ status: z.string().max(20).optional() }) } }, async (req) => {
    const { page, pageSize, status } = req.query;
    const total = Number((await queryOne<{ c: number }>(ctx.db.fivem, `SELECT COUNT(*) AS c FROM suggestions ${status ? 'WHERE status = ?' : ''}`, status ? [status] : []))?.c ?? 0);
    const items = await queryList(ctx.db.fivem, `SELECT id, user_id, username, content, status, reviewed_by, reviewed_at, review_reason, created_at FROM suggestions ${status ? 'WHERE status = ?' : ''} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...(status ? [status] : []), pageSize, (page - 1) * pageSize]);
    return { items, total, page, pageSize, writable: Boolean(ctx.db.fivemWrite) };
  });
  app.post('/suggestions/:id/review', { config: { permission: 'suggestions.review' }, schema: { tags: ['suggestions'], params: idParam, body: z.object({ status: z.enum(['approved', 'rejected', 'implemented']), reason: reasonSchema }) } }, async (req) => {
    if (!ctx.db.fivemWrite) throw conflict('La escritura en la base de FiveM está deshabilitada: las sugerencias se gestionan desde el bot de Discord.', 'FIVEM_WRITES_DISABLED');
    const discord = req.principal!.discordId ?? `intranet:${req.principal!.userId}`;
    const r = await execute(ctx.db.fivemWrite, 'UPDATE suggestions SET status = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP(), review_reason = ? WHERE id = ?', [req.body.status, discord.slice(0, 30), req.body.reason, req.params.id]);
    if (!r.affectedRows) throw notFound();
    await audit(req, { action: 'suggestion.review', module: 'suggestions', entityType: 'suggestion', entityId: req.params.id, reason: req.body.reason, after: { status: req.body.status } });
    return { ok: true };
  });
  app.get('/applications', { config: { permission: 'applications.view' }, schema: { tags: ['applications'], querystring: paginationQuery.extend({ status: z.enum(['pending', 'approved', 'rejected']).optional() }) } }, async (req) => {
    const { page, pageSize, status } = req.query;
    const total = Number((await queryOne<{ c: number }>(ctx.db.fivem, `SELECT COUNT(*) AS c FROM staff_applications ${status ? 'WHERE status = ?' : ''}`, status ? [status] : []))?.c ?? 0);
    const items = await queryList(ctx.db.fivem, `SELECT id, application_id, user_id, username, experience, reason, availability, previous_sanctions, server_changes, rules_proposed, status, reviewed_by, reviewed_at, created_at
      FROM staff_applications ${status ? 'WHERE status = ?' : ''} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...(status ? [status] : []), pageSize, (page - 1) * pageSize]);
    return { items, total, page, pageSize, writable: Boolean(ctx.db.fivemWrite) };
  });
  app.post('/applications/:id/review', { config: { permission: 'applications.review' }, schema: { tags: ['applications'], params: idParam, body: z.object({ status: z.enum(['approved', 'rejected']), reason: reasonSchema }) } }, async (req) => {
    if (!ctx.db.fivemWrite) throw conflict('La escritura en la base de FiveM está deshabilitada: las postulaciones se resuelven desde el bot de Discord.', 'FIVEM_WRITES_DISABLED');
    const r = await execute(ctx.db.fivemWrite, "UPDATE staff_applications SET status = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'pending'", [req.body.status, (req.principal!.discordId ?? `intranet:${req.principal!.userId}`).slice(0, 50), req.params.id]);
    if (!r.affectedRows) throw conflict('La postulación no existe o ya fue resuelta.');
    await audit(req, { action: 'application.review', module: 'applications', entityType: 'application', entityId: req.params.id, reason: req.body.reason, after: { status: req.body.status } });
    return { ok: true, note: req.body.status === 'approved' ? 'Para incorporar al postulante crea su cuenta en Gestión de Staff.' : null };
  });

};

export default corporateRoutes;
