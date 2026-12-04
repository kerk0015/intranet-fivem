import { randomInt } from 'node:crypto';
import { auditHash } from '../lib/audit.js';
import { execute, likeEscape, query, queryList, queryOne } from '@intranet/database';
import {
  ALL_PERMISSIONS, CEO_ONLY_PERMISSIONS, asJson, jsonText, GRADE_LABELS, PERMISSIONS, isPermissionKey, normalizeIdentifier, paginationQuery, reasonSchema, type PermissionKey,
} from '@intranet/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { loadDutyIntervals, mergedSeconds, periodBounds } from '../lib/duty.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { audit, auditSensitiveRead } from '../lib/http.js';
import { getLivePlayers } from '../lib/live.js';
import { invalidatePrincipal } from '../lib/principal.js';
import { rangeQuery, resolveRange } from '../lib/range.js';
import { revokeSession } from '../lib/session.js';
import { invalidateSettings } from '../lib/settings.js';
import { assertApprover, executeStaffAction, type StaffActionInput } from '../lib/staff-actions.js';
import { listStaff } from '../lib/staff-directory.js';
import { loadMafias } from '../lib/org.js';
import { hasFivemTable } from '../lib/schema.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });

/** Bitácoras, rendimiento, auditoría, seguridad, configuración, rangos, departamentos, identidades y Dirección. */
const governanceRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  // ── Bitácoras ─────────────────────────────────────────────────────────────────────
  app.get('/logs/me', { config: { permission: 'logs.view' }, schema: { tags: ['logs'] } }, async (req) => {
    const { day, week, month, now } = periodBounds();
    const intervals = await loadDutyIntervals(ctx, req.principal!.userId, month, now);
    return {
      onDuty: intervals.some((i) => i.end === null && i.source !== 'discord_bitacora' && i.source !== 'staff_bitacora'),
      seconds: { day: mergedSeconds(intervals, day, now), week: mergedSeconds(intervals, week, now), month: mergedSeconds(intervals, month, now) },
      sessions: intervals.slice(-50).reverse(),
    };
  });
  app.post('/logs/duty', { config: { permission: 'logs.view' }, schema: { tags: ['logs'], summary: 'Iniciar o finalizar servicio (bitácora manual)', body: z.object({ onDuty: z.boolean(), note: z.string().max(500).optional() }) } }, async (req) => {
    const uid = req.principal!.userId;
    const open = await queryOne<{ id: number }>(ctx.db.intranet, 'SELECT id FROM intranet_duty_sessions WHERE user_id = ? AND ended_at IS NULL', [uid]);
    if (req.body.onDuty) {
      if (open) throw conflict('Ya estás en servicio.');
      await execute(ctx.db.intranet, "INSERT INTO intranet_duty_sessions (user_id, source, started_at, note, created_by) VALUES (?, 'intranet', UTC_TIMESTAMP(3), ?, ?)", [uid, req.body.note ?? null, uid]);
    } else {
      if (!open) throw conflict('No tienes un servicio abierto.');
      await execute(ctx.db.intranet, 'UPDATE intranet_duty_sessions SET ended_at = UTC_TIMESTAMP(3), note = COALESCE(?, note) WHERE id = ?', [req.body.note ?? null, open.id]);
    }
    await audit(req, { action: req.body.onDuty ? 'duty.start' : 'duty.end', module: 'logs', entityType: 'user', entityId: uid });
    return { ok: true };
  });
  app.post('/logs/manual', {
    config: { permission: 'logs.manage' },
    schema: { tags: ['logs'], summary: 'Registrar una sesión manual para otro miembro', body: z.object({ userId: z.number().int().positive(), startedAt: z.string().datetime(), endedAt: z.string().datetime(), reason: reasonSchema }) },
  }, async (req) => {
    const s = new Date(req.body.startedAt); const e = new Date(req.body.endedAt);
    if (e <= s || e.getTime() - s.getTime() > 24 * 3600_000 || e > new Date()) throw badRequest('Rango horario inválido (máx. 24 h, no futuro).');
    if (req.body.userId === req.principal!.userId) throw forbidden('No puedes registrar sesiones manuales para ti mismo.');
    const r = await execute(ctx.db.intranet, "INSERT INTO intranet_duty_sessions (user_id, source, started_at, ended_at, note, created_by) VALUES (?, 'manual', ?, ?, ?, ?)", [req.body.userId, s, e, req.body.reason.slice(0, 500), req.principal!.userId]);
    await audit(req, { action: 'duty.manual_entry', module: 'logs', entityType: 'user', entityId: req.body.userId, reason: req.body.reason, after: { startedAt: s, endedAt: e } });
    return { id: r.insertId };
  });
  app.get('/logs/report', { config: { permission: 'logs.view' }, schema: { tags: ['logs'], querystring: rangeQuery } }, async (req) => {
    const { from, to } = resolveRange(req.query);
    const staff = (await listStaff(ctx)).filter((s) => s.status === 'active' && s.grade > 0);
    const depts = await query<{ user_id: number; name: string }>(ctx.db.intranet, 'SELECT m.user_id, d.name FROM intranet_department_members m JOIN intranet_departments d ON d.id = m.department_id');
    const rows = await Promise.all(staff.map(async (s) => {
      const iv = await loadDutyIntervals(ctx, s.id, from, to);
      return { userId: s.id, name: s.displayName, grade: GRADE_LABELS[s.grade], seconds: mergedSeconds(iv, from, to), sessions: iv.length, sources: [...new Set(iv.map((i) => i.source))], departments: depts.filter((d) => Number(d.user_id) === s.id).map((d) => d.name) };
    }));
    const byDept = new Map<string, number>();
    for (const r of rows) for (const d of r.departments.length ? r.departments : ['Sin departamento']) byDept.set(d, (byDept.get(d) ?? 0) + r.seconds);
    const daily = await query(ctx.db.intranet, `SELECT DATE_FORMAT(started_at, '%Y-%m-%d') AS day, ROUND(SUM(TIMESTAMPDIFF(SECOND, started_at, COALESCE(ended_at, UTC_TIMESTAMP(3)))) / 3600, 2) AS hours
      FROM intranet_duty_sessions WHERE started_at BETWEEN ? AND ? GROUP BY day ORDER BY day`, [from, to]);
    return { from, to, staff: rows.sort((a, b) => b.seconds - a.seconds), byDepartment: [...byDept.entries()].map(([name, seconds]) => ({ name, seconds })), dailyIntranet: daily };
  });

  // ── Rendimiento ───────────────────────────────────────────────────────────────────
  app.get('/performance', { config: { permission: 'performance.view' }, schema: { tags: ['performance'], querystring: rangeQuery } }, async (req) => {
    const { from, to } = resolveRange(req.query);
    const staff = (await listStaff(ctx)).filter((s) => s.status === 'active' && s.grade > 0);
    const discordIds = staff.map((s) => s.discordId).filter((x): x is string => Boolean(x));
    const tickets = discordIds.length && (await hasFivemTable(ctx, 'tickets')) ? await queryList<{ id: string; closed: number }>(ctx.db.fivem, 'SELECT closed_by AS id, COUNT(*) AS closed FROM tickets WHERE closed_by IN (?) AND closed_at BETWEEN ? AND ? GROUP BY closed_by', [discordIds, from, to]) : [];
    const points = discordIds.length && (await hasFivemTable(ctx, 'staff_points')) ? await queryList<{ staff_id: string; points: number }>(ctx.db.fivem, 'SELECT staff_id, points FROM staff_points WHERE staff_id IN (?)', [discordIds]) : [];
    const evals = await query<{ user_id: number; avg: number; n: number }>(ctx.db.intranet, 'SELECT user_id, AVG((score_attitude + score_knowledge + score_activity + score_communication) / 4) AS avg, COUNT(*) AS n FROM intranet_staff_evaluations GROUP BY user_id');
    const actions = await query<{ actor_user_id: number; n: number }>(ctx.db.intranet, "SELECT actor_user_id, COUNT(*) AS n FROM intranet_audit_logs WHERE created_at BETWEEN ? AND ? AND module IN ('sanctions','fivem','tickets') GROUP BY actor_user_id", [from, to]);
    const result = await Promise.all(staff.map(async (s) => {
      const iv = await loadDutyIntervals(ctx, s.id, from, to);
      const e = evals.find((x) => Number(x.user_id) === s.id);
      return {
        userId: s.id, name: s.displayName, grade: GRADE_LABELS[s.grade], dutyHours: Math.round(mergedSeconds(iv, from, to) / 36) / 100,
        ticketsClosed: s.discordId ? Number(tickets.find((t) => t.id === s.discordId)?.closed ?? 0) : null,
        points: s.discordId ? Number(points.find((p) => p.staff_id === s.discordId)?.points ?? 0) : null,
        evaluationAvg: e ? Math.round(Number(e.avg) * 100) / 100 : null, evaluations: e ? Number(e.n) : 0,
        intranetActions: Number(actions.find((a) => Number(a.actor_user_id) === s.id)?.n ?? 0),
      };
    }));
    return { from, to, items: result.sort((a, b) => b.dutyHours - a.dutyHours) };
  });

  // ── Auditoría centralizada ────────────────────────────────────────────────────────
  app.get('/audit', {
    config: { permission: 'audit.view' },
    schema: { tags: ['audit'], querystring: paginationQuery.extend({ source: z.enum(['intranet', 'admin_action_logs', 'bm_ban_logs', 'fivem_events', 'audit_logs']).default('intranet'), module: z.string().max(40).optional(), status: z.enum(['success', 'failure', 'denied']).optional(),
      actor: z.coerce.number().int().positive().optional(), entity: z.string().trim().max(120).optional(), action: z.string().trim().max(80).optional(),
      from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional() }) },
  }, async (req) => {
    const { page, pageSize, q, source, module, status, actor, entity, action, from, to } = req.query;
    await auditSensitiveRead(req, 'audit', 'audit_source', source);
    const like = q ? `%${likeEscape(q)}%` : null;
    const off = (page - 1) * pageSize;
    if (source === 'intranet') {
      const where: string[] = []; const params: unknown[] = [];
      if (like) { where.push('(actor_label LIKE ? OR action LIKE ? OR entity_id LIKE ? OR reason LIKE ? OR correlation_id = ?)'); params.push(like, like, like, like, q); }
      if (module) { where.push('module = ?'); params.push(module); }
      if (status) { where.push('status = ?'); params.push(status); }
      if (actor) { where.push('actor_user_id = ?'); params.push(actor); }
      if (entity) { where.push('entity_id = ?'); params.push(entity); }
      if (action) { where.push('action LIKE ?'); params.push(`${likeEscape(action)}%`); }
      if (from) { where.push('created_at >= ?'); params.push(new Date(from)); }
      if (to) { where.push('created_at <= ?'); params.push(new Date(to)); }
      const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const total = Number((await queryList<{ c: number }>(ctx.db.intranet, `SELECT COUNT(*) AS c FROM intranet_audit_logs ${w}`, params))[0]?.c ?? 0);
      const items = await queryList(ctx.db.intranet, `SELECT id, uuid, actor_user_id, actor_label, action, module, entity_type, entity_id, reason, status, before_data, after_data, correlation_id, ip_masked, created_at
        FROM intranet_audit_logs ${w} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, pageSize, off]);
      const modules = await queryList<{ module: string }>(ctx.db.intranet, 'SELECT DISTINCT module FROM intranet_audit_logs ORDER BY module');
      return { source, items, total, page, pageSize, modules: modules.map((m) => m.module) };
    }
    // Fuentes existentes de FiveM: solo lectura, conservando el origen.
    const defs = {
      admin_action_logs: { cols: 'id, executor_name AS actor, executor_discord_id, target_name AS target, action, reason, status, created_at', search: 'executor_name LIKE ? OR target_name LIKE ? OR action LIKE ?', order: 'id' },
      bm_ban_logs: { cols: 'id, staff_name AS actor, action, ban_id, target, details, created_at', search: 'staff_name LIKE ? OR target LIKE ? OR action LIKE ?', order: 'id' },
      fivem_events: { cols: 'id, player_name AS actor, player_steam_id, event_type AS action, event_data, created_at', search: 'player_name LIKE ? OR event_type LIKE ? OR player_steam_id LIKE ?', order: 'id' },
      audit_logs: { cols: 'id, actor_id AS actor, target_id AS target, action, category, details, created_at', search: 'actor_id LIKE ? OR target_id LIKE ? OR action LIKE ?', order: 'id' },
    } as const;
    const d = defs[source];
    const w = like ? `WHERE ${d.search}` : '';
    const params = like ? [like, like, like] : [];
    const total = Number((await queryList<{ c: number }>(ctx.db.fivem, `SELECT COUNT(*) AS c FROM ${source} ${w}`, params))[0]?.c ?? 0);
    const items = await queryList(ctx.db.fivem, `SELECT ${d.cols} FROM ${source} ${w} ORDER BY ${d.order} DESC LIMIT ? OFFSET ?`, [...params, pageSize, off]);
    return { source, items, total, page, pageSize };
  });
  app.get('/audit/verify', { config: { permission: 'audit.view' }, schema: { tags: ['audit'], summary: 'Verifica la integridad de la cadena de hashes' } }, async (req) => {
    const rows = await query<Record<string, unknown>>(ctx.db.intranet, 'SELECT * FROM intranet_audit_logs ORDER BY id');
    let prev: string | null = null; let broken: number | null = null;
    for (const r of rows) {
      const payload = { uuid: r['uuid'], actor: r['actor_user_id'] === null ? null : Number(r['actor_user_id']), action: r['action'], module: r['module'], entityType: r['entity_type'], entityId: r['entity_id'], reason: r['reason'], status: r['status'], before: jsonText(r['before_data']), after: jsonText(r['after_data']), correlationId: r['correlation_id'], createdAt: new Date(r['created_at'] as string).toISOString() };
      if (r['prev_hash'] !== prev || auditHash(prev, payload) !== r['hash']) { broken = Number(r['id']); break; }
      prev = String(r['hash']);
    }
    await audit(req, { action: 'audit.verify_chain', module: 'audit', status: broken ? 'failure' : 'success', after: { records: rows.length, brokenAt: broken } });
    return { records: rows.length, valid: broken === null, brokenAt: broken };
  });

  // ── Seguridad ─────────────────────────────────────────────────────────────────────
  app.get('/security/overview', { config: { permission: 'security.view' }, schema: { tags: ['security'] } }, async (req) => {
    await auditSensitiveRead(req, 'security', 'overview', 'global');
    const [failed24, locked, sessions, byEvent, suspiciousIps] = await Promise.all([
      queryOne(ctx.db.intranet, "SELECT COUNT(*) AS c FROM intranet_connection_logs WHERE event IN ('login_failed','mfa_failed','oauth_denied') AND created_at > DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 DAY)"),
      query(ctx.db.intranet, 'SELECT id, username, display_name, locked_until, failed_attempts FROM intranet_users WHERE locked_until > UTC_TIMESTAMP(3)'),
      queryOne(ctx.db.intranet, 'SELECT COUNT(*) AS c FROM intranet_auth_sessions WHERE revoked_at IS NULL AND expires_at > UTC_TIMESTAMP(3)'),
      query(ctx.db.intranet, "SELECT event, COUNT(*) AS c FROM intranet_connection_logs WHERE created_at > DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 7 DAY) GROUP BY event"),
      query(ctx.db.intranet, `SELECT ip_masked, country, COUNT(*) AS failures, COUNT(DISTINCT username_attempted) AS usernames, MAX(created_at) AS last
         FROM intranet_connection_logs WHERE event IN ('login_failed','mfa_failed','oauth_denied') AND created_at > DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 DAY)
         GROUP BY ip_hash, ip_masked, country HAVING failures >= 5 ORDER BY failures DESC LIMIT 20`),
    ]);
    return { failedLast24h: failed24, lockedAccounts: locked, activeSessions: sessions, eventsLast7d: byEvent, suspiciousSources: suspiciousIps, geoipEnabled: ctx.geo.enabled };
  });
  app.get('/security/connection-logs', {
    config: { permission: 'security.view' },
    schema: { tags: ['security'], querystring: paginationQuery.extend({ event: z.string().max(30).optional(), userId: z.coerce.number().int().optional() }) },
  }, async (req) => {
    const { page, pageSize, q, event, userId } = req.query;
    const where: string[] = []; const params: unknown[] = [];
    if (event) { where.push('l.event = ?'); params.push(event); }
    if (userId) { where.push('l.user_id = ?'); params.push(userId); }
    if (q) { where.push('(l.username_attempted LIKE ? OR u.display_name LIKE ?)'); params.push(`%${likeEscape(q)}%`, `%${likeEscape(q)}%`); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    await auditSensitiveRead(req, 'security', 'connection_logs', `${event ?? '*'}:${userId ?? '*'}`);
    const total = Number((await queryList<{ c: number }>(ctx.db.intranet, `SELECT COUNT(*) AS c FROM intranet_connection_logs l LEFT JOIN intranet_users u ON u.id = l.user_id ${w}`, params))[0]?.c ?? 0);
    const items = await queryList(ctx.db.intranet, `SELECT l.id, l.user_id, u.display_name, l.username_attempted, l.event, l.method, l.ip_masked, l.country, l.user_agent, l.detail, l.created_at
      FROM intranet_connection_logs l LEFT JOIN intranet_users u ON u.id = l.user_id ${w} ORDER BY l.id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
    return { items, total, page, pageSize };
  });
  app.get('/security/sessions', { config: { permission: 'security.view' }, schema: { tags: ['security'] } }, async () =>
    (await query<{ id: string }>(ctx.db.intranet, `SELECT s.id, s.user_id, u.display_name, s.method, s.mfa_verified, s.created_at, s.last_seen_at, s.expires_at, s.ip_masked, s.country, s.user_agent
      FROM intranet_auth_sessions s JOIN intranet_users u ON u.id = s.user_id WHERE s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP(3) ORDER BY s.last_seen_at DESC LIMIT 500`))
      .map((s) => ({ ...s, id: s.id.slice(0, 16) })));
  app.post('/security/sessions/:id/revoke', { config: { permission: 'security.manage' }, schema: { tags: ['security'], params: z.object({ id: z.string().regex(/^[0-9a-f]{16}$/) }), body: z.object({ reason: reasonSchema }) } }, async (req) => {
    const s = await queryOne<{ id: string; user_id: number }>(ctx.db.intranet, 'SELECT id, user_id FROM intranet_auth_sessions WHERE id LIKE ? AND revoked_at IS NULL', [`${req.params.id}%`]);
    if (!s) throw notFound('Sesión no encontrada.');
    await revokeSession(ctx, s.id, req.principal!.userId, req.body.reason);
    ctx.realtime.toUser(Number(s.user_id), 'session:revoked', { reason: req.body.reason });
    await audit(req, { action: 'security.session_revoke', module: 'security', entityType: 'user', entityId: s.user_id, reason: req.body.reason });
    return { ok: true };
  });
  app.get('/security/connection-logs/:id/ip', { config: { permission: ['security.manage', 'connections.view_sensitive'] }, schema: { tags: ['security'], summary: 'Revela la IP completa (auditado)', params: idParam, querystring: z.object({ reason: reasonSchema }) } }, async (req) => {
    const r = await queryOne<{ ip_enc: string | null }>(ctx.db.intranet, 'SELECT ip_enc FROM intranet_connection_logs WHERE id = ?', [req.params.id]);
    if (!r?.ip_enc) throw notFound('La IP no está disponible (retención vencida o no registrada).');
    await audit(req, { action: 'security.reveal_ip', module: 'security', entityType: 'connection_log', entityId: req.params.id, reason: req.query.reason });
    return { ip: ctx.cipher.decrypt(r.ip_enc) };
  });

  // ── Conexiones de FiveM (globales) ────────────────────────────────────────────────
  app.get('/connections', { config: { permission: 'connections.view' }, schema: { tags: ['connections'], querystring: paginationQuery.extend({ open: z.enum(['true', 'false']).optional() }) } }, async (req) => {
    const { page, pageSize, q, open } = req.query;
    const where: string[] = []; const params: unknown[] = [];
    if (q) { where.push('(player_name LIKE ? OR identifier = ?)'); params.push(`%${likeEscape(q)}%`, q.toLowerCase()); }
    if (open) where.push(open === 'true' ? 'disconnected_at IS NULL' : 'disconnected_at IS NOT NULL');
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = Number((await queryList<{ c: number }>(ctx.db.intranet, `SELECT COUNT(*) AS c FROM intranet_fivem_sessions ${w}`, params))[0]?.c ?? 0);
    const showCountry = req.principal!.permissions.includes('connections.view_sensitive');
    const items = await queryList(ctx.db.intranet, `SELECT id, identifier, server_id, player_name, connected_at, disconnected_at, disconnect_reason, ${showCountry ? 'ip_masked, country,' : ''}
      TIMESTAMPDIFF(SECOND, connected_at, COALESCE(disconnected_at, UTC_TIMESTAMP(3))) AS duration_seconds FROM intranet_fivem_sessions ${w} ORDER BY connected_at DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
    const lastDb = await query(ctx.db.fivem, 'SELECT identifier, firstname, lastname, last_disconnect FROM users WHERE last_disconnect IS NOT NULL ORDER BY last_disconnect DESC LIMIT 20');
    return { items, total, page, pageSize, recentDisconnectsDb: lastDb, note: 'Conexiones de FiveM registradas por intranet_bridge (distintas de las sesiones de la intranet).' };
  });

  // ── Identidades vinculadas ────────────────────────────────────────────────────────
  app.get('/identities', { config: { permission: 'identities.view' }, schema: { tags: ['identities'] } }, async () => {
    const links = await query(ctx.db.intranet, `SELECT l.id, l.user_id, u.display_name, l.type, l.value, l.verified_method, l.verified_at, c.display_name AS created_by
      FROM intranet_identity_links l JOIN intranet_users u ON u.id = l.user_id LEFT JOIN intranet_users c ON c.id = l.created_by ORDER BY u.display_name, l.type`);
    const botCodes = (await hasFivemTable(ctx, 'link_codes')) ? await query(ctx.db.fivem, 'SELECT discord_id, fivem_id, steam_id, used_at, created_at FROM link_codes WHERE used_at IS NOT NULL ORDER BY used_at DESC LIMIT 100') : [];
    const legacyStaff = (await hasFivemTable(ctx, 'staffweb')) ? await query(ctx.db.fivem, 'SELECT steam, nickname, rangeStaff, idFiveM FROM staffweb') : [];
    return {
      links, discordBotLinks: botCodes,
      legacyStaffweb: legacyStaff.map((s) => ({ ...s, steamNormalized: normalizeIdentifier(s['steam'], 'steam64')?.value ?? null, licenseNormalized: normalizeIdentifier(s['idFiveM'], 'license')?.value ?? null })),
    };
  });
  app.post('/identities/link-code', { config: { permission: 'dashboard.view' }, schema: { tags: ['identities'], summary: 'Genera un código para vincular la cuenta de FiveM (/intranet-vincular)' } }, async (req) => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('');
    await ctx.kv.set(`link:code:${code}`, JSON.stringify({ userId: req.principal!.userId }), 600);
    await audit(req, { action: 'identity.link_code_issued', module: 'identities', entityType: 'user', entityId: req.principal!.userId });
    return { code, expiresInSeconds: 600, command: `/intranet-vincular ${code}` };
  });
  app.post('/identities', {
    config: { permission: 'identities.manage' },
    schema: { tags: ['identities'], summary: 'Vinculación manual verificada por un administrador', body: z.object({ userId: z.number().int().positive(), type: z.enum(['license', 'steam64', 'discord', 'fivem']), value: z.string().min(1).max(80), reason: reasonSchema }) },
  }, async (req) => {
    if (req.body.userId === req.principal!.userId) throw forbidden('No puedes vincular identidades manualmente a tu propia cuenta.');
    const n = normalizeIdentifier(req.body.value, req.body.type);
    if (!n) throw badRequest(`El valor no es un identificador ${req.body.type} válido.`);
    const existing = await queryOne<{ user_id: number }>(ctx.db.intranet, 'SELECT user_id FROM intranet_identity_links WHERE type = ? AND value = ?', [n.type, n.value]);
    if (existing) throw conflict(Number(existing.user_id) === req.body.userId ? 'La identidad ya está vinculada a este usuario.' : 'La identidad ya está vinculada a otra cuenta.');
    if (n.type === 'license' && !(await queryOne(ctx.db.fivem, 'SELECT identifier FROM users WHERE identifier = ?', [n.value]))) throw badRequest('No existe un personaje con ese identifier.');
    await execute(ctx.db.intranet, "INSERT INTO intranet_identity_links (user_id, type, value, verified_method, created_by) VALUES (?,?,?,'admin_manual',?)", [req.body.userId, n.type, n.value, req.principal!.userId]);
    await invalidatePrincipal(ctx, req.body.userId);
    await audit(req, { action: 'identity.link_manual', module: 'identities', entityType: 'user', entityId: req.body.userId, reason: req.body.reason, after: { type: n.type } });
    return { ok: true };
  });
  app.delete('/identities/:id', { config: { permission: 'identities.manage' }, schema: { tags: ['identities'], params: idParam, body: z.object({ reason: reasonSchema }) } }, async (req) => {
    const l = await queryOne<{ user_id: number; type: string; value: string }>(ctx.db.intranet, 'SELECT user_id, type, value FROM intranet_identity_links WHERE id = ?', [req.params.id]);
    if (!l) throw notFound();
    await execute(ctx.db.intranet, 'DELETE FROM intranet_identity_links WHERE id = ?', [req.params.id]);
    await audit(req, { action: 'identity.unlink', module: 'identities', entityType: 'user', entityId: l.user_id, reason: req.body.reason, before: { type: l.type } });
    return { ok: true };
  });

  // ── Rangos y permisos (RBAC) ──────────────────────────────────────────────────────
  app.get('/ranks', { config: { permission: 'ranks.view' }, schema: { tags: ['ranks'] } }, async () => {
    const roles = await query<{ id: number; key: string; name: string; grade: number | null; is_system: number; description: string | null }>(ctx.db.intranet, 'SELECT id, `key`, name, grade, is_system, description FROM intranet_roles ORDER BY grade IS NULL, grade');
    const rp = await query<{ role_id: number; permission_key: string }>(ctx.db.intranet, 'SELECT role_id, permission_key FROM intranet_role_permissions');
    const adminPerms = await query(ctx.db.fivem, 'SELECT grade, permission, allowed FROM admin_permissions ORDER BY grade, permission');
    const legacyRanks = await query(ctx.db.fivem, 'SELECT id_rango_administrador AS id, nombre_rango_administrador AS name FROM rangos_administradores ORDER BY id_rango_administrador');
    return {
      roles: roles.map((r) => ({ ...r, permissions: rp.filter((x) => Number(x.role_id) === Number(r.id)).map((x) => x.permission_key) })),
      catalog: ALL_PERMISSIONS.map((k) => ({ key: k, description: PERMISSIONS[k], module: k.split('.')[0], ceoOnly: CEO_ONLY_PERMISSIONS.includes(k) })),
      inGameAdminPermissions: adminPerms, legacyRanks,
      note: 'admin_permissions (FiveM) define las acciones in-game por grado; los roles de la intranet definen el acceso a módulos.',
    };
  });
  app.put('/ranks/:id/permissions', {
    config: { permission: 'ranks.manage' },
    schema: { tags: ['ranks'], params: idParam, body: z.object({ permissions: z.array(z.string().max(100)).max(200), reason: reasonSchema }) },
  }, async (req) => {
    const role = await queryOne<{ id: number; grade: number | null; key: string }>(ctx.db.intranet, 'SELECT id, grade, `key` FROM intranet_roles WHERE id = ?', [req.params.id]);
    if (!role) throw notFound();
    if (role.grade === 100) throw forbidden('El rol CEO conserva siempre todos los permisos.');
    const perms = [...new Set(req.body.permissions)];
    for (const p of perms) {
      if (!isPermissionKey(p)) throw badRequest(`Permiso desconocido: ${p}`);
      if (CEO_ONLY_PERMISSIONS.includes(p as PermissionKey)) throw badRequest(`El permiso ${p} es exclusivo del CEO.`);
    }
    const before = await query(ctx.db.intranet, 'SELECT permission_key FROM intranet_role_permissions WHERE role_id = ?', [role.id]);
    await execute(ctx.db.intranet, 'DELETE FROM intranet_role_permissions WHERE role_id = ?', [role.id]);
    for (const p of perms) await execute(ctx.db.intranet, 'INSERT INTO intranet_role_permissions (role_id, permission_key) VALUES (?,?)', [role.id, p]);
    const users = await query<{ id: number }>(ctx.db.intranet, 'SELECT id FROM intranet_users');
    for (const u of users) await invalidatePrincipal(ctx, Number(u.id));
    await audit(req, { action: 'ranks.permissions_update', module: 'ranks', entityType: 'role', entityId: role.key, reason: req.body.reason, before: before.map((b) => b['permission_key']), after: perms });
    return { ok: true };
  });

  // ── Departamentos internos ────────────────────────────────────────────────────────
  app.get('/departments', { config: { permission: 'departments.view' }, schema: { tags: ['departments'] } }, async () => {
    const depts = await query<{ id: number }>(ctx.db.intranet, 'SELECT * FROM intranet_departments ORDER BY sort_order, name');
    const members = await query<{ department_id: number }>(ctx.db.intranet, `SELECT m.department_id, m.user_id, m.role, m.position_title, u.display_name, u.avatar_url, u.status
      FROM intranet_department_members m JOIN intranet_users u ON u.id = m.user_id ORDER BY m.role, u.display_name`);
    return depts.map((d) => ({ ...d, members: members.filter((m) => Number(m.department_id) === Number(d.id)) }));
  });
  app.post('/departments', {
    config: { permission: 'departments.manage' },
    schema: { tags: ['departments'], body: z.object({ key: z.string().regex(/^[a-z0-9_]{2,50}$/), name: z.string().trim().min(2).max(80), description: z.string().max(500).nullable().default(null), color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable().default(null), icon: z.string().max(40).nullable().default(null), parentId: z.number().int().positive().nullable().default(null) }) },
  }, async (req) => {
    const b = req.body;
    if (await queryOne(ctx.db.intranet, 'SELECT id FROM intranet_departments WHERE `key` = ?', [b.key])) throw conflict('La clave ya existe.');
    const r = await execute(ctx.db.intranet, 'INSERT INTO intranet_departments (`key`, name, description, color, icon, parent_id, sort_order) VALUES (?,?,?,?,?,?, 100)', [b.key, b.name, b.description, b.color, b.icon, b.parentId]);
    await audit(req, { action: 'department.create', module: 'departments', entityType: 'department', entityId: r.insertId, after: b });
    return { id: r.insertId };
  });
  app.patch('/departments/:id', {
    config: { permission: 'departments.manage' },
    schema: { tags: ['departments'], params: idParam, body: z.object({ name: z.string().trim().min(2).max(80).optional(), description: z.string().max(500).nullable().optional(), color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable().optional(), active: z.boolean().optional(), reason: reasonSchema }) },
  }, async (req) => {
    const d = await queryOne(ctx.db.intranet, 'SELECT * FROM intranet_departments WHERE id = ?', [req.params.id]);
    if (!d) throw notFound();
    await execute(ctx.db.intranet, 'UPDATE intranet_departments SET name = COALESCE(?, name), description = IF(?, ?, description), color = IF(?, ?, color), active = COALESCE(?, active) WHERE id = ?',
      [req.body.name ?? null, req.body.description !== undefined ? 1 : 0, req.body.description ?? null, req.body.color !== undefined ? 1 : 0, req.body.color ?? null, req.body.active === undefined ? null : req.body.active ? 1 : 0, req.params.id]);
    await audit(req, { action: 'department.update', module: 'departments', entityType: 'department', entityId: req.params.id, reason: req.body.reason, before: d, after: req.body });
    return { ok: true };
  });

  // ── Configuración general e integraciones ─────────────────────────────────────────
  const SETTING_SCHEMAS: Record<string, z.ZodTypeAny> = {
    'security.session_ttl_hours': z.number().int().min(1).max(168),
    'security.max_failed_attempts': z.number().int().min(3).max(20),
    'security.lockout_minutes': z.number().int().min(1).max(1440),
    'security.require_mfa_min_grade': z.number().int().refine((g) => [0, 30, 50, 80, 90, 100].includes(g)).refine((g) => g === 0 || g <= 100),
    'retention.connection_logs_days': z.number().int().min(7).max(365),
    'retention.ip_days': z.number().int().min(1).max(90),
    'retention.fivem_sessions_days': z.number().int().min(7).max(365),
    'features.tickets_enabled': z.boolean(),
    'features.calendar_enabled': z.boolean(),
    'branding.server_name': z.string().min(1).max(60),
    'players.max_slots': z.number().int().min(0).max(4096),
  };
  app.get('/settings', { config: { permission: 'settings.manage' }, schema: { tags: ['settings'] } }, async () => query(ctx.db.intranet, 'SELECT `key`, value, updated_at FROM intranet_settings ORDER BY `key`'));
  app.put('/settings/:key', { config: { permission: 'settings.manage' }, schema: { tags: ['settings'], params: z.object({ key: z.string().max(80) }), body: z.object({ value: z.unknown(), reason: reasonSchema }) } }, async (req) => {
    const schema = SETTING_SCHEMAS[req.params.key];
    if (!schema) throw badRequest('Clave de configuración desconocida.');
    const v = schema.safeParse(req.body.value);
    if (!v.success) throw badRequest('Valor inválido para esta configuración.');
    if (req.params.key === 'security.require_mfa_min_grade' && (v.data === 0 || (v.data as number) > 80)) throw badRequest('Por seguridad, la 2FA debe ser obligatoria al menos desde Head Staff (80).');
    const before = await queryOne(ctx.db.intranet, 'SELECT value FROM intranet_settings WHERE `key` = ?', [req.params.key]);
    await execute(ctx.db.intranet, 'INSERT INTO intranet_settings (`key`, value, updated_by) VALUES (?,?,?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)', [req.params.key, JSON.stringify(v.data), req.principal!.userId]);
    await invalidateSettings(ctx);
    await audit(req, { action: 'settings.update', module: 'settings', entityType: 'setting', entityId: req.params.key, reason: req.body.reason, before, after: { value: v.data } });
    return { ok: true };
  });
  app.get('/integrations', { config: { permission: 'integrations.manage' }, schema: { tags: ['settings'] } }, async () => {
    const live = await getLivePlayers(ctx);
    return {
      discordOAuth: { configured: Boolean(ctx.cfg.DISCORD_CLIENT_ID && ctx.cfg.DISCORD_CLIENT_SECRET), guildRequired: ctx.cfg.DISCORD_REQUIRE_GUILD, guildId: ctx.cfg.DISCORD_GUILD_ID ? `…${ctx.cfg.DISCORD_GUILD_ID.slice(-4)}` : null },
      fivemBridge: { bridgeId: ctx.cfg.BRIDGE_ID, connected: live !== null, ipAllowlist: ctx.cfg.BRIDGE_ALLOWED_IPS ? 'configurada' : 'sin restricción (se recomienda configurarla)' },
      fivemDatabase: { writesEnabled: ctx.cfg.FIVEM_DB_WRITES_ENABLED },
      redis: ctx.kv.kind, geoip: ctx.geo.enabled,
      discordBot: { configured: false, note: 'Integración de respuestas en Discord pendiente: requiere un bot con API propia.' },
      note: 'Los secretos (client secret, BRIDGE_SECRET, claves) se gestionan exclusivamente mediante variables de entorno y nunca se muestran.',
    };
  });

  // ── Dirección: aprobaciones, organigrama, informes ────────────────────────────────
  app.get('/approvals', { config: { permission: 'ceo.panel' }, schema: { tags: ['ceo'] } }, async () =>
    query(ctx.db.intranet, `SELECT a.id, a.action, a.target_user_id, t.display_name AS target, a.payload, a.reason, a.status, a.created_at, a.expires_at, a.resolved_at, a.resolution_note,
      r.display_name AS requested_by, a.requested_by AS requested_by_id, s.display_name AS resolved_by FROM intranet_approvals a LEFT JOIN intranet_users t ON t.id = a.target_user_id
      LEFT JOIN intranet_users r ON r.id = a.requested_by LEFT JOIN intranet_users s ON s.id = a.resolved_by ORDER BY a.status = 'pending' DESC, a.created_at DESC LIMIT 200`));
  app.post('/approvals/:id/resolve', { config: { permission: 'approvals.resolve' }, schema: { tags: ['ceo'], params: idParam, body: z.object({ approve: z.boolean(), note: reasonSchema }) } }, async (req) => {
    const a = await queryOne<{ id: number; action: string; target_user_id: number | null; payload: unknown; status: string; requested_by: number; expires_at: Date }>(ctx.db.intranet, 'SELECT * FROM intranet_approvals WHERE id = ?', [req.params.id]);
    if (!a) throw notFound();
    if (a.status !== 'pending' || new Date(a.expires_at) < new Date()) throw conflict('La solicitud ya no está pendiente.');
    await assertApprover(ctx, req.principal!.userId, Number(a.requested_by), a.target_user_id === null ? null : Number(a.target_user_id));
    if (!req.body.approve) {
      await execute(ctx.db.intranet, "UPDATE intranet_approvals SET status = 'rejected', resolved_by = ?, resolution_note = ?, resolved_at = UTC_TIMESTAMP(3) WHERE id = ?", [req.principal!.userId, req.body.note, a.id]);
      await audit(req, { action: 'approval.reject', module: 'ceo', entityType: 'approval', entityId: a.id, reason: req.body.note });
      return { ok: true, status: 'rejected' };
    }
    const input = asJson<StaffActionInput>(a.payload);
    const requester = await queryOne<{ display_name: string }>(ctx.db.intranet, 'SELECT display_name FROM intranet_users WHERE id = ?', [a.requested_by]);
    try {
      const res = await executeStaffAction(ctx, { userId: Number(a.requested_by), grade: 100, label: requester?.display_name ?? 'CEO' }, Number(a.target_user_id), input, req.correlationId);
      await execute(ctx.db.intranet, "UPDATE intranet_approvals SET status = 'approved', resolved_by = ?, resolution_note = ?, resolved_at = UTC_TIMESTAMP(3) WHERE id = ?", [req.principal!.userId, req.body.note, a.id]);
      await audit(req, { action: `approval.approve.${a.action}`, module: 'ceo', entityType: 'user', entityId: a.target_user_id, reason: req.body.note, before: res.before, after: { ...(res.after as object), requestedBy: a.requested_by } });
      return { ok: true, status: 'approved' };
    } catch (e) {
      await execute(ctx.db.intranet, "UPDATE intranet_approvals SET status = 'failed', resolved_by = ?, resolution_note = ?, resolved_at = UTC_TIMESTAMP(3) WHERE id = ?", [req.principal!.userId, (e as Error).message.slice(0, 1000), a.id]);
      throw e;
    }
  });
  app.get('/orgchart', { config: { permission: 'orgchart.view' }, schema: { tags: ['ceo'] } }, async () => {
    const staff = (await listStaff(ctx)).filter((s) => s.status === 'active' && s.grade > 0);
    const depts = await query(ctx.db.intranet, 'SELECT id, `key`, name, color, icon, parent_id FROM intranet_departments WHERE active = 1 ORDER BY sort_order');
    const members = await query(ctx.db.intranet, 'SELECT department_id, user_id, role, position_title FROM intranet_department_members');
    return { staff: staff.map((s) => ({ id: s.id, name: s.displayName, avatarUrl: s.avatarUrl, grade: s.grade, gradeLabel: GRADE_LABELS[s.grade], supervisorId: s.supervisorId })), departments: depts, members };
  });
  app.get('/executive', { config: { permission: 'reports.executive' }, schema: { tags: ['ceo'], querystring: rangeQuery } }, async (req) => {
    const { from, to } = resolveRange(req.query);
    const [actionsByModule, staffChanges, sanctions, tickets, economy, mafias, approvalsPending, peak] = await Promise.all([
      query(ctx.db.intranet, 'SELECT module, COUNT(*) AS count FROM intranet_audit_logs WHERE created_at BETWEEN ? AND ? GROUP BY module ORDER BY count DESC', [from, to]),
      query(ctx.db.intranet, 'SELECT action, COUNT(*) AS count FROM intranet_staff_history WHERE created_at BETWEEN ? AND ? GROUP BY action', [from, to]),
      queryOne(ctx.db.intranet, "SELECT COUNT(*) AS requested FROM intranet_action_queue WHERE type IN ('ban','warn','kick') AND created_at BETWEEN ? AND ?", [from, to]),
      (await hasFivemTable(ctx, 'tickets')) ? queryOne(ctx.db.fivem, "SELECT COUNT(*) AS opened, SUM(status = 'closed') AS closed FROM tickets WHERE created_at BETWEEN ? AND ?", [from, to]) : Promise.resolve(null),
      queryOne(ctx.db.fivem, "SELECT SUM(CAST(JSON_VALUE(accounts, '$.money') AS DECIMAL(20,0))) AS cash, SUM(CAST(JSON_VALUE(accounts, '$.bank') AS DECIMAL(20,0))) AS bank, SUM(CAST(JSON_VALUE(accounts, '$.black_money') AS DECIMAL(20,0))) AS black_money FROM users"),
      loadMafias(ctx),
      queryOne(ctx.db.intranet, "SELECT COUNT(*) AS c FROM intranet_approvals WHERE status = 'pending'"),
      queryOne(ctx.db.intranet, 'SELECT MAX(players) AS peak, ROUND(AVG(players), 1) AS avg FROM intranet_server_samples WHERE sampled_at BETWEEN ? AND ? AND online = 1', [from, to]),
    ]);
    return {
      from, to, actionsByModule, staffChanges, sanctionsRequested: sanctions, tickets, economyIc: economy, approvalsPending, players: peak,
      mafias: { total: mafias.length, expired: mafias.filter((m) => m.expired).length, withoutBoss: mafias.filter((m) => !m.bosses.length).length, inconsistencies: mafias.reduce((s, m) => s + m.inconsistencies.length, 0) },
    };
  });

  // ── Búsqueda global (Ctrl+K) ──────────────────────────────────────────────────────
  app.get('/search', { config: { permission: 'dashboard.view', rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { tags: ['search'], querystring: z.object({ q: z.string().trim().min(2).max(60) }) } }, async (req) => {
    const p = req.principal!;
    const like = `%${likeEscape(req.query.q)}%`;
    const out: { type: string; id: string; label: string; sublabel: string | null; href: string }[] = [];
    if (p.permissions.includes('players.view')) {
      const n = normalizeIdentifier(req.query.q);
      const rows = await queryList<{ identifier: string; firstname: string | null; lastname: string | null; job: string | null }>(ctx.db.fivem,
        `SELECT identifier, firstname, lastname, job FROM users WHERE CONCAT_WS(' ', firstname, lastname) LIKE ? ${n ? 'OR identifier = ? OR steam = ? OR discord_id = ?' : ''} LIMIT 6`,
        n ? [like, n.value, n.value, n.value] : [like]);
      rows.forEach((r) => out.push({ type: 'player', id: r.identifier, label: [r.firstname, r.lastname].filter(Boolean).join(' ') || r.identifier, sublabel: r.job, href: `/jugadores/${r.identifier}` }));
    }
    if (p.permissions.includes('vehicles.view')) {
      (await queryList<{ plate: string }>(ctx.db.fivem, 'SELECT plate FROM owned_vehicles WHERE plate LIKE ? LIMIT 4', [like]))
        .forEach((v) => out.push({ type: 'vehicle', id: v.plate, label: v.plate, sublabel: 'Vehículo', href: `/vehiculos/${encodeURIComponent(v.plate)}` }));
    }
    if (p.permissions.includes('staff.view')) {
      (await queryList<{ id: number; display_name: string; username: string }>(ctx.db.intranet, 'SELECT id, display_name, username FROM intranet_users WHERE display_name LIKE ? OR username LIKE ? LIMIT 4', [like, like]))
        .forEach((s) => out.push({ type: 'staff', id: String(s.id), label: s.display_name, sublabel: `@${s.username}`, href: `/staff/${s.id}` }));
    }
    if (p.permissions.includes('mafias.view')) {
      (await loadMafias(ctx)).filter((m) => m.displayName.toLowerCase().includes(req.query.q.toLowerCase())).slice(0, 4)
        .forEach((m) => out.push({ type: 'mafia', id: `${m.source}:${m.id}`, label: m.displayName, sublabel: 'Mafia', href: `/mafias/${m.source}/${m.id}` }));
    }
    if (p.permissions.includes('factions.view')) {
      (await queryList<{ name: string; label: string }>(ctx.db.fivem, 'SELECT name, MAX(label) AS label FROM jobs WHERE name LIKE ? OR label LIKE ? GROUP BY name LIMIT 4', [like, like]))
        .forEach((j) => out.push({ type: 'faction', id: j.name, label: j.label || j.name, sublabel: 'Facción / empresa', href: `/facciones/${j.name}` }));
    }
    return { results: out };
  });
};

export default governanceRoutes;
