import { randomBytes } from 'node:crypto';
import { hashPassword } from '@intranet/auth';
import { execute, query, queryList, queryOne } from '@intranet/database';
import {
  CEO_ONLY_PERMISSIONS, GRADE_LABELS, canonicalGrade, isDiscordSnowflake, isPermissionKey, reasonSchema, usernameSchema, type PermissionKey,
} from '@intranet/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { loadDutyIntervals, mergedSeconds, periodBounds, externalIds } from '../lib/duty.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { audit, auditSensitiveRead } from '../lib/http.js';
import { getLivePlayers } from '../lib/live.js';
import { notifyUsers } from '../lib/notify.js';
import { issuePasswordReset } from '../lib/password-reset.js';
import { invalidatePrincipal } from '../lib/principal.js';
import { revokeAllSessions } from '../lib/session.js';
import { authorizeStaffAction, executeStaffAction, loadTarget } from '../lib/staff-actions.js';
import { listStaff } from '../lib/staff-directory.js';
import { hasFivemTable } from '../lib/schema.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });
const gradeValue = z.number().int().refine((g) => [0, 30, 50, 80, 90, 100].includes(g), 'Grado no válido (0, 30, 50, 80, 90, 100)');

const staffRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;
  const actorOf = (req: { principal: { userId: number; grade: 0 | 30 | 50 | 80 | 90 | 100; displayName: string } | null }) =>
    ({ userId: req.principal!.userId, grade: req.principal!.grade, label: req.principal!.displayName });

  app.get('/', { config: { permission: 'staff.view' }, schema: { tags: ['staff'], summary: 'Directorio de Staff' } }, async () => {
    const [staff, depts, duty, live, links] = await Promise.all([
      listStaff(ctx),
      query<{ user_id: number; name: string; role: string }>(ctx.db.intranet, 'SELECT m.user_id, d.name, m.role FROM intranet_department_members m JOIN intranet_departments d ON d.id = m.department_id'),
      query<{ user_id: number }>(ctx.db.intranet, 'SELECT DISTINCT user_id FROM intranet_duty_sessions WHERE ended_at IS NULL'),
      getLivePlayers(ctx),
      query<{ user_id: number; value: string }>(ctx.db.intranet, "SELECT user_id, value FROM intranet_identity_links WHERE type = 'license'"),
    ]);
    const onDuty = new Set(duty.map((d) => Number(d.user_id)));
    const online = new Set((live ?? []).map((p) => p.identifier));
    return {
      liveAvailable: Boolean(live),
      items: staff.map((s) => ({
        ...s, gradeLabel: GRADE_LABELS[s.grade],
        departments: depts.filter((d) => Number(d.user_id) === s.id).map((d) => ({ name: d.name, role: d.role })),
        onDuty: onDuty.has(s.id),
        inGame: live ? links.some((l) => Number(l.user_id) === s.id && online.has(l.value)) : null,
      })),
    };
  });

  app.get('/:id', { config: { permission: 'staff.view' }, schema: { tags: ['staff'], summary: 'Expediente interno', params: idParam } }, async (req) => {
    const p = req.principal!;
    const staff = (await listStaff(ctx)).find((s) => s.id === req.params.id);
    if (!staff) throw notFound('Miembro no encontrado.');
    const [history, evaluations, leaves, objectives, departments, identities, supervisor] = await Promise.all([
      query(ctx.db.intranet, `SELECT h.id, h.action, h.from_grade, h.to_grade, h.detail, h.reason, h.created_at, a.display_name AS actor
         FROM intranet_staff_history h LEFT JOIN intranet_users a ON a.id = h.actor_id WHERE h.user_id = ? ORDER BY h.created_at DESC`, [staff.id]),
      p.permissions.includes('staff.evaluate') || p.userId === staff.id
        ? query(ctx.db.intranet, `SELECT e.*, a.display_name AS evaluator FROM intranet_staff_evaluations e LEFT JOIN intranet_users a ON a.id = e.evaluator_id WHERE e.user_id = ? ORDER BY e.created_at DESC`, [staff.id])
        : Promise.resolve(null),
      query(ctx.db.intranet, 'SELECT id, type, starts_on, ends_on, reason, status, reviewed_at FROM intranet_staff_leaves WHERE user_id = ? ORDER BY starts_on DESC LIMIT 50', [staff.id]),
      query<{ id: number; title: string; metric: string; target_value: number; manual_progress: number; period_start: string; period_end: string }>(ctx.db.intranet,
        "SELECT id, title, metric, target_value, manual_progress, DATE_FORMAT(period_start, '%Y-%m-%d') AS period_start, DATE_FORMAT(period_end, '%Y-%m-%d') AS period_end FROM intranet_staff_objectives WHERE user_id = ? ORDER BY period_end DESC", [staff.id]),
      query(ctx.db.intranet, 'SELECT d.id, d.name, m.role, m.position_title FROM intranet_department_members m JOIN intranet_departments d ON d.id = m.department_id WHERE m.user_id = ?', [staff.id]),
      p.permissions.includes('identities.view') ? query(ctx.db.intranet, 'SELECT type, value, verified_method, verified_at FROM intranet_identity_links WHERE user_id = ?', [staff.id]) : Promise.resolve(null),
      staff.supervisorId ? queryOne<{ id: number; display_name: string }>(ctx.db.intranet, 'SELECT id, display_name FROM intranet_users WHERE id = ?', [staff.supervisorId]) : Promise.resolve(null),
    ]);
    let notes = null;
    if (p.permissions.includes('staff.notes')) {
      notes = await query(ctx.db.intranet, `SELECT n.id, n.kind, n.body, n.min_grade, n.created_at, a.display_name AS author FROM intranet_staff_notes n
         LEFT JOIN intranet_users a ON a.id = n.author_id WHERE n.user_id = ? AND n.min_grade <= ? ORDER BY n.created_at DESC`, [staff.id, p.grade]);
      await auditSensitiveRead(req, 'staff', 'staff_notes', String(staff.id));
    }
    const { day, week, month, now } = periodBounds();
    const intervals = await loadDutyIntervals(ctx, staff.id, month, now);
    const ext = await externalIds(ctx, staff.id);
    const hasTickets = await hasFivemTable(ctx, 'tickets');
    const ticketStats = ext.discord && hasTickets ? await queryOne<{ claimed: number; closed: number }>(ctx.db.fivem,
      'SELECT SUM(claimed_by = ?) AS claimed, SUM(closed_by = ?) AS closed FROM tickets WHERE claimed_by = ? OR closed_by = ?', [ext.discord, ext.discord, ext.discord, ext.discord]) : null;
    const points = ext.discord && (await hasFivemTable(ctx, 'staff_points')) ? await queryOne<{ points: number; tickets_closed: number }>(ctx.db.fivem, 'SELECT points, tickets_closed FROM staff_points WHERE staff_id = ?', [ext.discord]) : null;
    const legacyPoints = ext.discord && (await hasFivemTable(ctx, 'points')) ? await queryOne<{ total: number }>(ctx.db.fivem, 'SELECT SUM(totalPoints) AS total FROM points WHERE userId = ?', [ext.discord]) : null;
    const sanctionSources = ([['bm_bans', 'staff_identifier'], ['fivem_bans', 'admin_discord_id'], ['sanctions', 'staff_id'], ['ck_logs', 'staff_identifier']] as const);
    const presentSources = [];
    for (const [t, col] of sanctionSources) if (await hasFivemTable(ctx, t)) presentSources.push(`(SELECT COUNT(*) FROM \`${t}\` WHERE \`${col}\` IN (?))`);
    const sanctionsApplied = ext.values.length && presentSources.length ? (await queryList<{ c: number }>(ctx.db.fivem,
      `SELECT ${presentSources.join(' + ')} AS c`, presentSources.map(() => ext.values)))[0] ?? null : null;
    const objectivesWithProgress = await Promise.all(objectives.map(async (o) => {
      let progress = o.manual_progress;
      if (o.metric === 'duty_hours') {
        const from = new Date(`${o.period_start}T00:00:00Z`); const to = new Date(`${o.period_end}T23:59:59Z`);
        progress = Math.floor(mergedSeconds(await loadDutyIntervals(ctx, staff.id, from, to), from, to) / 3600);
      } else if (o.metric === 'tickets_closed' && ext.discord && hasTickets) {
        progress = Number((await queryOne<{ c: number }>(ctx.db.fivem, 'SELECT COUNT(*) AS c FROM tickets WHERE closed_by = ? AND closed_at BETWEEN ? AND ?', [ext.discord, `${o.period_start} 00:00:00`, `${o.period_end} 23:59:59`]))?.c ?? 0);
      }
      return { ...o, progress, completed: progress >= o.target_value };
    }));
    return {
      profile: { ...staff, gradeLabel: GRADE_LABELS[staff.grade], supervisor },
      departments, identities, history,
      promotions: history.filter((h) => h['action'] === 'promote'), demotions: history.filter((h) => h['action'] === 'demote'),
      evaluations, notes, leaves, objectives: objectivesWithProgress,
      duty: {
        onDuty: intervals.some((i) => i.end === null),
        seconds: { day: mergedSeconds(intervals, day, now), week: mergedSeconds(intervals, week, now), month: mergedSeconds(intervals, month, now) },
        sources: [...new Set(intervals.map((i) => i.source))],
      },
      tickets: ticketStats ? { claimed: Number(ticketStats.claimed ?? 0), closed: Number(ticketStats.closed ?? 0) } : null,
      points: points ? { points: Number(points.points), ticketsClosed: Number(points.tickets_closed) } : legacyPoints?.total ? { points: Number(legacyPoints.total), ticketsClosed: null } : null,
      sanctionsApplied: sanctionsApplied ? Number(sanctionsApplied.c) : null,
      canManage: p.permissions.includes('staff.manage') && p.userId !== staff.id && p.grade > staff.grade,
    };
  });

  // ── Incorporación ─────────────────────────────────────────────────────────────────
  app.post('/', {
    config: { permission: ['staff.manage', 'users.manage'] },
    schema: {
      tags: ['staff'], summary: 'Incorporar Staff (crea cuenta interna pre-autorizada)',
      body: z.object({
        username: usernameSchema, displayName: z.string().trim().min(2).max(64), grade: gradeValue,
        bmAdminUserId: z.number().int().positive().nullable().default(null), discordId: z.string().refine(isDiscordSnowflake, 'Discord ID inválido').nullable().default(null),
        departmentId: z.number().int().positive().nullable().default(null), supervisorId: z.number().int().positive().nullable().default(null),
        passwordLogin: z.boolean().default(true), reason: reasonSchema,
      }),
    },
  }, async (req) => {
    const b = req.body;
    const p = req.principal!;
    let grade = b.grade;
    if (b.bmAdminUserId) {
      const bm = await queryOne<{ grade: number; active: number; discord_id: string }>(ctx.db.fivem, 'SELECT grade, active, discord_id FROM bm_admin_users WHERE id = ?', [b.bmAdminUserId]);
      if (!bm) throw badRequest('bm_admin_users.id indicado no existe.');
      if (await queryOne(ctx.db.intranet, 'SELECT id FROM intranet_users WHERE bm_admin_user_id = ?', [b.bmAdminUserId])) throw conflict('Esa cuenta administrativa ya está vinculada a otro usuario interno.');
      if (b.discordId && bm.discord_id !== b.discordId) throw badRequest('El Discord ID no coincide con el registrado en bm_admin_users.');
      grade = canonicalGrade(bm.grade);
    }
    if (grade >= p.grade) throw forbidden('No puedes incorporar a alguien con un grado igual o superior al tuyo.');
    if (grade === 0) throw badRequest('El grado 0 no otorga acceso.');
    if (await queryOne(ctx.db.intranet, 'SELECT id FROM intranet_users WHERE username = ?', [b.username])) throw conflict('El nombre de usuario ya existe.');
    if (b.discordId && await queryOne(ctx.db.intranet, 'SELECT id FROM intranet_users WHERE discord_id = ?', [b.discordId])) throw conflict('Ese Discord ya está vinculado a otra cuenta.');
    const temp = b.passwordLogin ? `${randomBytes(9).toString('base64url')}-${randomBytes(3).toString('hex').toUpperCase()}7k` : null;
    const r = await execute(ctx.db.intranet,
      `INSERT INTO intranet_users (username, display_name, password_hash, must_change_password, base_grade, bm_admin_user_id, discord_id, supervisor_id, joined_at, created_by)
       VALUES (?,?,?,1,?,?,?,?, UTC_DATE(), ?)`,
      [b.username, b.displayName, temp ? await hashPassword(temp) : null, b.bmAdminUserId ? 0 : grade, b.bmAdminUserId, b.discordId, b.supervisorId, p.userId]);
    const id = r.insertId;
    if (b.discordId) await execute(ctx.db.intranet, "INSERT IGNORE INTO intranet_identity_links (user_id, type, value, verified_method, created_by) VALUES (?, 'discord', ?, 'admin_manual', ?)", [id, b.discordId, p.userId]);
    if (b.departmentId) await execute(ctx.db.intranet, 'INSERT IGNORE INTO intranet_department_members (department_id, user_id, added_by) VALUES (?,?,?)', [b.departmentId, id, p.userId]);
    await execute(ctx.db.intranet, "INSERT INTO intranet_staff_history (user_id, action, to_grade, reason, actor_id, correlation_id) VALUES (?, 'onboard', ?, ?, ?, ?)", [id, grade, b.reason, p.userId, req.correlationId]);
    await audit(req, { action: 'staff.onboard', module: 'staff', entityType: 'user', entityId: id, reason: b.reason, after: { username: b.username, grade, bmAdminUserId: b.bmAdminUserId, discordId: b.discordId } });
    return { id, temporaryPassword: temp, note: temp ? 'Contraseña temporal: se muestra una sola vez. El usuario deberá cambiarla al ingresar.' : 'Acceso solo mediante Discord OAuth2.' };
  });

  // ── Acciones jerárquicas ──────────────────────────────────────────────────────────
  const actionBody = z.object({ newGrade: gradeValue.optional(), suspendedUntil: z.string().datetime().optional(), reason: reasonSchema });
  for (const action of ['promote', 'demote', 'dismiss', 'suspend'] as const) {
    app.post(`/:id/${action}`, {
      config: { permission: action === 'dismiss' || action === 'suspend' ? ['staff.manage', 'staff.dismiss'] : 'staff.manage' },
      schema: { tags: ['staff'], params: idParam, body: actionBody },
    }, async (req) => {
      if ((action === 'promote' || action === 'demote') && req.body.newGrade === undefined) throw badRequest('Debes indicar el nuevo grado.');
      const actor = actorOf(req);
      const { target, requiresApproval } = await authorizeStaffAction(ctx, actor, req.params.id, action, req.body.newGrade);
      const input = { action, newGrade: req.body.newGrade, suspendedUntil: req.body.suspendedUntil, reason: req.body.reason };
      if (requiresApproval) {
        const r = await execute(ctx.db.intranet,
          "INSERT INTO intranet_approvals (action, target_user_id, payload, reason, requested_by, expires_at) VALUES (?,?,?,?,?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 7 DAY))",
          [`staff.${action}`, target.id, JSON.stringify(input), req.body.reason, actor.userId]);
        await audit(req, { action: `staff.${action}.approval_requested`, module: 'staff', entityType: 'user', entityId: target.id, reason: req.body.reason, after: input });
        return { status: 'pending_approval', approvalId: r.insertId };
      }
      const res = await executeStaffAction(ctx, actor, target.id, input, req.correlationId);
      await audit(req, { action: `staff.${action}`, module: 'staff', entityType: 'user', entityId: target.id, reason: req.body.reason, before: res.before, after: res.after });
      return { status: 'done', ...res };
    });
  }

  app.post('/:id/unsuspend', { config: { permission: ['staff.manage', 'staff.dismiss'] }, schema: { tags: ['staff'], params: idParam, body: z.object({ reason: reasonSchema }) } }, async (req) => {
    const { target } = await authorizeStaffAction(ctx, actorOf(req), req.params.id, 'suspend');
    if (target.status !== 'suspended') throw badRequest('El usuario no está suspendido.');
    await execute(ctx.db.intranet, "UPDATE intranet_users SET status = 'active', suspended_until = NULL, status_reason = NULL WHERE id = ?", [target.id]);
    await execute(ctx.db.intranet, "INSERT INTO intranet_staff_history (user_id, action, reason, actor_id, correlation_id) VALUES (?, 'unsuspend', ?, ?, ?)", [target.id, req.body.reason, req.principal!.userId, req.correlationId]);
    await invalidatePrincipal(ctx, target.id);
    await audit(req, { action: 'staff.unsuspend', module: 'staff', entityType: 'user', entityId: target.id, reason: req.body.reason });
    return { ok: true };
  });

  app.post('/:id/warn', { config: { permission: 'staff.manage' }, schema: { tags: ['staff'], params: idParam, body: z.object({ reason: reasonSchema }) } }, async (req) => {
    const { target } = await authorizeStaffAction(ctx, actorOf(req), req.params.id, 'warn');
    await execute(ctx.db.intranet, "INSERT INTO intranet_staff_notes (user_id, author_id, kind, min_grade, body) VALUES (?, ?, 'warning', 30, ?)", [target.id, req.principal!.userId, req.body.reason]);
    await execute(ctx.db.intranet, "INSERT INTO intranet_staff_history (user_id, action, reason, actor_id, correlation_id) VALUES (?, 'warn', ?, ?, ?)", [target.id, req.body.reason, req.principal!.userId, req.correlationId]);
    await notifyUsers(ctx, [target.id], { type: 'staff', title: 'Advertencia interna', body: req.body.reason, link: '/perfil' });
    await audit(req, { action: 'staff.warn', module: 'staff', entityType: 'user', entityId: target.id, reason: req.body.reason });
    return { ok: true };
  });

  app.post('/:id/departments', {
    config: { permission: 'staff.manage' },
    schema: { tags: ['staff'], params: idParam, body: z.object({ departmentId: z.number().int().positive(), role: z.enum(['lead', 'member']).default('member'), positionTitle: z.string().max(80).nullable().default(null), remove: z.boolean().default(false), reason: reasonSchema }) },
  }, async (req) => {
    const { target } = await authorizeStaffAction(ctx, actorOf(req), req.params.id, 'assign_department');
    const dept = await queryOne<{ name: string }>(ctx.db.intranet, 'SELECT name FROM intranet_departments WHERE id = ?', [req.body.departmentId]);
    if (!dept) throw notFound('Departamento no encontrado.');
    if (req.body.remove) await execute(ctx.db.intranet, 'DELETE FROM intranet_department_members WHERE department_id = ? AND user_id = ?', [req.body.departmentId, target.id]);
    else await execute(ctx.db.intranet, `INSERT INTO intranet_department_members (department_id, user_id, role, position_title, added_by) VALUES (?,?,?,?,?)
      ON DUPLICATE KEY UPDATE role = VALUES(role), position_title = VALUES(position_title)`, [req.body.departmentId, target.id, req.body.role, req.body.positionTitle, req.principal!.userId]);
    await execute(ctx.db.intranet, "INSERT INTO intranet_staff_history (user_id, action, detail, reason, actor_id, correlation_id) VALUES (?, 'department', ?, ?, ?, ?)",
      [target.id, `${req.body.remove ? 'Retirado de' : 'Asignado a'} ${dept.name}${req.body.remove ? '' : ` (${req.body.role === 'lead' ? 'responsable' : 'miembro'})`}`, req.body.reason, req.principal!.userId, req.correlationId]);
    await invalidatePrincipal(ctx, target.id);
    await audit(req, { action: req.body.remove ? 'staff.department_remove' : 'staff.department_assign', module: 'staff', entityType: 'user', entityId: target.id, reason: req.body.reason, after: req.body });
    return { ok: true };
  });

  app.post('/:id/supervisor', { config: { permission: 'staff.manage' }, schema: { tags: ['staff'], params: idParam, body: z.object({ supervisorId: z.number().int().positive().nullable(), reason: reasonSchema }) } }, async (req) => {
    const { target } = await authorizeStaffAction(ctx, actorOf(req), req.params.id, 'assign_supervisor');
    if (req.body.supervisorId === target.id) throw badRequest('Un usuario no puede supervisarse a sí mismo.');
    if (req.body.supervisorId) {
      const sup = await loadTarget(ctx, req.body.supervisorId);
      if (sup.grade <= target.grade) throw badRequest('El supervisor debe tener un grado superior al supervisado.');
    }
    await execute(ctx.db.intranet, 'UPDATE intranet_users SET supervisor_id = ? WHERE id = ?', [req.body.supervisorId, target.id]);
    await execute(ctx.db.intranet, "INSERT INTO intranet_staff_history (user_id, action, detail, reason, actor_id, correlation_id) VALUES (?, 'supervisor', ?, ?, ?, ?)", [target.id, `Supervisor: ${req.body.supervisorId ?? 'ninguno'}`, req.body.reason, req.principal!.userId, req.correlationId]);
    await audit(req, { action: 'staff.supervisor', module: 'staff', entityType: 'user', entityId: target.id, reason: req.body.reason, after: req.body });
    return { ok: true };
  });

  app.put('/:id/permissions', {
    config: { permission: ['staff.manage', 'ranks.view'] },
    schema: { tags: ['staff'], summary: 'Modificar permisos individuales (overrides)', params: idParam, body: z.object({ overrides: z.array(z.object({ permission: z.string().max(100), effect: z.enum(['allow', 'deny']) })).max(100), reason: reasonSchema }) },
  }, async (req) => {
    const { target, requiresApproval } = await authorizeStaffAction(ctx, actorOf(req), req.params.id, 'set_permissions');
    if (requiresApproval) throw forbidden('Los permisos de un CEO no pueden modificarse individualmente.');
    const p = req.principal!;
    for (const o of req.body.overrides) {
      if (!isPermissionKey(o.permission)) throw badRequest(`Permiso desconocido: ${o.permission}`);
      // Nadie puede conceder un permiso que no posee ni un permiso exclusivo de CEO.
      if (o.effect === 'allow' && (!p.permissions.includes(o.permission) || CEO_ONLY_PERMISSIONS.includes(o.permission as PermissionKey))) {
        throw forbidden(`No puedes conceder el permiso ${o.permission}.`);
      }
    }
    const before = await query(ctx.db.intranet, 'SELECT permission_key, effect FROM intranet_user_permissions WHERE user_id = ?', [target.id]);
    await execute(ctx.db.intranet, 'DELETE FROM intranet_user_permissions WHERE user_id = ?', [target.id]);
    for (const o of req.body.overrides) {
      await execute(ctx.db.intranet, 'INSERT INTO intranet_user_permissions (user_id, permission_key, effect, reason, granted_by) VALUES (?,?,?,?,?)', [target.id, o.permission, o.effect, req.body.reason, p.userId]);
    }
    await execute(ctx.db.intranet, "INSERT INTO intranet_staff_history (user_id, action, detail, reason, actor_id, correlation_id) VALUES (?, 'permissions', ?, ?, ?, ?)", [target.id, `${req.body.overrides.length} ajustes de permisos`, req.body.reason, p.userId, req.correlationId]);
    await invalidatePrincipal(ctx, target.id);
    await audit(req, { action: 'staff.permissions_update', module: 'ranks', entityType: 'user', entityId: target.id, reason: req.body.reason, before, after: req.body.overrides });
    return { ok: true };
  });

  app.get('/:id/permissions', { config: { permission: ['staff.view', 'ranks.view'] }, schema: { tags: ['staff'], params: idParam } }, async (req) =>
    query(ctx.db.intranet, `SELECT p.permission_key, p.effect, p.reason, p.created_at, g.display_name AS granted_by FROM intranet_user_permissions p
      LEFT JOIN intranet_users g ON g.id = p.granted_by WHERE p.user_id = ?`, [req.params.id]));

  app.post('/:id/reset-access', {
    config: { permission: ['staff.manage', 'users.manage'] },
    schema: { tags: ['staff'], summary: 'Restablecer acceso (desbloquea, cierra sesiones y emite enlace de recuperación)', params: idParam, body: z.object({ resetMfa: z.boolean().default(false), reason: reasonSchema }) },
  }, async (req) => {
    const { target } = await authorizeStaffAction(ctx, actorOf(req), req.params.id, 'reset_access');
    await execute(ctx.db.intranet, `UPDATE intranet_users SET failed_attempts = 0, locked_until = NULL${req.body.resetMfa ? ', totp_enabled = 0, totp_secret_enc = NULL, recovery_codes_hash = NULL' : ''} WHERE id = ?`, [target.id]);
    const revoked = await revokeAllSessions(ctx, target.id, req.principal!.userId, 'Restablecimiento de acceso');
    const link = await issuePasswordReset(ctx, target.id, req.principal!.userId);
    await execute(ctx.db.intranet, "INSERT INTO intranet_staff_history (user_id, action, detail, reason, actor_id, correlation_id) VALUES (?, 'reset_access', ?, ?, ?, ?)", [target.id, req.body.resetMfa ? 'Incluye reinicio de 2FA' : null, req.body.reason, req.principal!.userId, req.correlationId]);
    await invalidatePrincipal(ctx, target.id);
    await audit(req, { action: 'staff.reset_access', module: 'security', entityType: 'user', entityId: target.id, reason: req.body.reason, after: { sessionsRevoked: revoked, mfaReset: req.body.resetMfa } });
    return { resetLink: link, expiresInMinutes: 60, note: 'Comparte este enlace por un canal privado. Se muestra una sola vez.' };
  });

  // ── Notas, evaluaciones, licencias y objetivos ───────────────────────────────────
  app.post('/:id/notes', { config: { permission: 'staff.notes' }, schema: { tags: ['staff'], params: idParam, body: z.object({ body: z.string().trim().min(3).max(5000), minGrade: gradeValue.default(80) }) } }, async (req) => {
    await loadTarget(ctx, req.params.id);
    if (req.body.minGrade > req.principal!.grade) throw badRequest('La visibilidad no puede superar tu propio grado.');
    const r = await execute(ctx.db.intranet, "INSERT INTO intranet_staff_notes (user_id, author_id, kind, min_grade, body) VALUES (?, ?, 'note', ?, ?)", [req.params.id, req.principal!.userId, req.body.minGrade, req.body.body]);
    await audit(req, { action: 'staff.note_create', module: 'staff', entityType: 'user', entityId: req.params.id });
    return { id: r.insertId };
  });

  const score = z.number().int().min(1).max(5);
  app.post('/:id/evaluations', {
    config: { permission: 'staff.evaluate' },
    schema: { tags: ['staff'], params: idParam, body: z.object({ periodLabel: z.string().trim().min(3).max(40), attitude: score, knowledge: score, activity: score, communication: score, comments: z.string().max(5000).nullable().default(null) }) },
  }, async (req) => {
    const { target } = await authorizeStaffAction(ctx, actorOf(req), req.params.id, 'evaluate');
    const b = req.body;
    const r = await execute(ctx.db.intranet, `INSERT INTO intranet_staff_evaluations (user_id, evaluator_id, period_label, score_attitude, score_knowledge, score_activity, score_communication, comments)
      VALUES (?,?,?,?,?,?,?,?)`, [target.id, req.principal!.userId, b.periodLabel, b.attitude, b.knowledge, b.activity, b.communication, b.comments]);
    await notifyUsers(ctx, [target.id], { type: 'staff', title: 'Nueva evaluación de desempeño', body: b.periodLabel, link: '/perfil' });
    await audit(req, { action: 'staff.evaluate', module: 'staff', entityType: 'user', entityId: target.id, after: { periodLabel: b.periodLabel } });
    return { id: r.insertId };
  });

  app.post('/:id/leaves', {
    config: { permission: 'staff.view' },
    schema: { tags: ['staff'], summary: 'Solicitar o registrar una licencia/ausencia', params: idParam, body: z.object({ type: z.enum(['vacation', 'personal', 'medical', 'other']), startsOn: z.string().date(), endsOn: z.string().date(), reason: reasonSchema }) },
  }, async (req) => {
    const own = req.params.id === req.principal!.userId;
    if (!own && !req.principal!.permissions.includes('staff.leaves')) throw forbidden();
    if (req.body.endsOn < req.body.startsOn) throw badRequest('La fecha de fin debe ser posterior al inicio.');
    const r = await execute(ctx.db.intranet, 'INSERT INTO intranet_staff_leaves (user_id, type, starts_on, ends_on, reason, status, reviewed_by, reviewed_at) VALUES (?,?,?,?,?,?,?,?)',
      [req.params.id, req.body.type, req.body.startsOn, req.body.endsOn, req.body.reason, own ? 'pending' : 'approved', own ? null : req.principal!.userId, own ? null : new Date()]);
    await audit(req, { action: 'staff.leave_create', module: 'staff', entityType: 'user', entityId: req.params.id, reason: req.body.reason, after: req.body });
    return { id: r.insertId };
  });

  app.patch('/leaves/:leaveId', {
    config: { permission: 'staff.leaves' },
    schema: { tags: ['staff'], params: z.object({ leaveId: z.coerce.number().int().positive() }), body: z.object({ status: z.enum(['approved', 'rejected', 'cancelled']) }) },
  }, async (req) => {
    const leave = await queryOne<{ user_id: number; status: string }>(ctx.db.intranet, 'SELECT user_id, status FROM intranet_staff_leaves WHERE id = ?', [req.params.leaveId]);
    if (!leave) throw notFound();
    if (Number(leave.user_id) === req.principal!.userId) throw forbidden('No puedes resolver tu propia licencia.');
    await execute(ctx.db.intranet, 'UPDATE intranet_staff_leaves SET status = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP(3) WHERE id = ?', [req.body.status, req.principal!.userId, req.params.leaveId]);
    await notifyUsers(ctx, [Number(leave.user_id)], { type: 'staff', title: `Licencia ${req.body.status === 'approved' ? 'aprobada' : req.body.status === 'rejected' ? 'rechazada' : 'cancelada'}`, link: '/perfil' });
    await audit(req, { action: 'staff.leave_review', module: 'staff', entityType: 'leave', entityId: req.params.leaveId, before: { status: leave.status }, after: req.body });
    return { ok: true };
  });

  app.post('/:id/objectives', {
    config: { permission: 'staff.evaluate' },
    schema: { tags: ['staff'], params: idParam, body: z.object({ title: z.string().trim().min(3).max(150), metric: z.enum(['duty_hours', 'tickets_closed', 'custom']), targetValue: z.number().int().min(1).max(100000), periodStart: z.string().date(), periodEnd: z.string().date() }) },
  }, async (req) => {
    await authorizeStaffAction(ctx, actorOf(req), req.params.id, 'evaluate');
    if (req.body.periodEnd < req.body.periodStart) throw badRequest('Periodo inválido.');
    const r = await execute(ctx.db.intranet, 'INSERT INTO intranet_staff_objectives (user_id, title, metric, target_value, period_start, period_end, created_by) VALUES (?,?,?,?,?,?,?)',
      [req.params.id, req.body.title, req.body.metric, req.body.targetValue, req.body.periodStart, req.body.periodEnd, req.principal!.userId]);
    await audit(req, { action: 'staff.objective_create', module: 'staff', entityType: 'user', entityId: req.params.id, after: req.body });
    return { id: r.insertId };
  });

  app.patch('/objectives/:objectiveId', { config: { permission: 'staff.evaluate' }, schema: { tags: ['staff'], params: z.object({ objectiveId: z.coerce.number().int().positive() }), body: z.object({ manualProgress: z.number().int().min(0).max(100000) }) } }, async (req) => {
    const r = await execute(ctx.db.intranet, "UPDATE intranet_staff_objectives SET manual_progress = ? WHERE id = ? AND metric = 'custom'", [req.body.manualProgress, req.params.objectiveId]);
    if (!r.affectedRows) throw badRequest('Solo los objetivos personalizados admiten progreso manual.');
    await audit(req, { action: 'staff.objective_progress', module: 'staff', entityType: 'objective', entityId: req.params.objectiveId, after: req.body });
    return { ok: true };
  });

  app.get('/admin-accounts/unlinked', { config: { permission: ['staff.manage', 'users.manage'] }, schema: { tags: ['staff'], summary: 'Cuentas de bm_admin_users sin cuenta interna' } }, async () => {
    const linked = await query<{ bm_admin_user_id: number }>(ctx.db.intranet, 'SELECT bm_admin_user_id FROM intranet_users WHERE bm_admin_user_id IS NOT NULL');
    const ids = linked.map((l) => Number(l.bm_admin_user_id));
    const rows = await queryList<{ id: number; discord_id: string; discord_name: string | null; grade: number; active: number; steam_id: string | null }>(ctx.db.fivem,
      `SELECT id, discord_id, discord_name, grade, active, steam_id FROM bm_admin_users ${ids.length ? 'WHERE id NOT IN (?)' : ''} ORDER BY grade DESC`, ids.length ? [ids] : []);
    return rows.map((r) => ({ ...r, canonicalGrade: canonicalGrade(r.grade), gradeLabel: GRADE_LABELS[canonicalGrade(r.grade)], nonCanonical: ![0, 30, 50, 80, 90, 100].includes(Number(r.grade)) }));
  });

};

export default staffRoutes;
