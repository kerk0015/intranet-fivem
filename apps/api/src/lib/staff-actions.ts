import { execute, queryOne } from '@intranet/database';
import { GRADE_LABELS, canonicalGrade, checkStaffAction, type CanonicalGrade, type StaffAction } from '@intranet/shared';
import type { AppContext } from './context.js';
import { AppError, conflict, forbidden, notFound } from './errors.js';
import { notifyUsers } from './notify.js';
import { countActiveCeos, invalidatePrincipal, loadPrincipal, resolveGrade } from './principal.js';
import { revokeAllSessions } from './session.js';

export interface StaffActionInput {
  action: Extract<StaffAction, 'promote' | 'demote' | 'dismiss' | 'suspend'>;
  newGrade?: number;
  suspendedUntil?: string;
  reason: string;
}

export interface ActionActor { userId: number; grade: CanonicalGrade; label: string }

export async function loadTarget(ctx: AppContext, userId: number) {
  const u = await queryOne<{ id: number; username: string; display_name: string; status: string; base_grade: number; bm_admin_user_id: number | null }>(
    ctx.db.intranet, 'SELECT id, username, display_name, status, base_grade, bm_admin_user_id FROM intranet_users WHERE id = ?', [userId]);
  if (!u) throw notFound('Miembro del Staff no encontrado.');
  const g = await resolveGrade(ctx, u);
  return { ...u, grade: g.grade, rawGrade: g.raw, active: u.status === 'active' && g.grade > 0 };
}

/** Valida jerarquía y devuelve si requiere aprobación (lanza si está prohibido). */
export async function authorizeStaffAction(ctx: AppContext, actor: ActionActor, targetId: number, action: StaffAction, newGrade?: number) {
  const target = await loadTarget(ctx, targetId);
  const decision = checkStaffAction({
    actor: { userId: actor.userId, grade: actor.grade },
    target: { userId: target.id, grade: target.grade, active: target.active },
    action, newGrade, activeCeoCount: await countActiveCeos(ctx),
  });
  if (!decision.allowed) throw new AppError(403, decision.code, decision.message);
  return { target, requiresApproval: decision.requiresApproval };
}

/**
 * Ejecuta una acción de Staff ya autorizada. Las modificaciones de grado de cuentas vinculadas a
 * bm_admin_users escriben en FiveM SOLO si FIVEM_DB_WRITES_ENABLED=true (usuario SQL de escritura).
 */
export async function executeStaffAction(ctx: AppContext, actor: ActionActor, targetId: number, input: StaffActionInput, correlationId: string): Promise<{ before: unknown; after: unknown }> {
  const target = await loadTarget(ctx, targetId);
  const before = { status: target.status, grade: target.grade };
  switch (input.action) {
    case 'promote':
    case 'demote': {
      const ng = canonicalGrade(input.newGrade);
      if (target.bm_admin_user_id !== null) {
        if (!ctx.db.fivemWrite) throw conflict('La cuenta está vinculada a bm_admin_users y la escritura en la base de FiveM está deshabilitada (FIVEM_DB_WRITES_ENABLED=false). Ajusta el grado desde el panel del juego o habilita la escritura.', 'FIVEM_WRITES_DISABLED');
        await execute(ctx.db.fivemWrite, 'UPDATE bm_admin_users SET grade = ? WHERE id = ?', [ng, target.bm_admin_user_id]);
      } else {
        await execute(ctx.db.intranet, 'UPDATE intranet_users SET base_grade = ? WHERE id = ?', [ng, target.id]);
      }
      await execute(ctx.db.intranet, 'INSERT INTO intranet_staff_history (user_id, action, from_grade, to_grade, reason, actor_id, correlation_id) VALUES (?,?,?,?,?,?,?)',
        [target.id, input.action, target.grade, ng, input.reason, actor.userId, correlationId]);
      await invalidatePrincipal(ctx, target.id);
      await notifyUsers(ctx, [target.id], { type: 'staff', title: input.action === 'promote' ? 'Has sido ascendido' : 'Cambio de rango', body: `Nuevo rango: ${GRADE_LABELS[ng]}`, link: '/perfil' });
      return { before, after: { grade: ng } };
    }
    case 'dismiss': {
      await execute(ctx.db.intranet, "UPDATE intranet_users SET status = 'revoked', status_reason = ? WHERE id = ?", [input.reason.slice(0, 500), target.id]);
      let fivemUpdated = false;
      if (target.bm_admin_user_id !== null && ctx.db.fivemWrite) {
        await execute(ctx.db.fivemWrite, 'UPDATE bm_admin_users SET active = 0 WHERE id = ?', [target.bm_admin_user_id]);
        fivemUpdated = true;
      }
      await execute(ctx.db.intranet, "INSERT INTO intranet_staff_history (user_id, action, from_grade, to_grade, reason, actor_id, correlation_id, detail) VALUES (?, 'dismiss', ?, 0, ?, ?, ?, ?)",
        [target.id, target.grade, input.reason, actor.userId, correlationId, fivemUpdated ? 'bm_admin_users.active = 0' : 'Acceso in-game no modificado (escritura FiveM deshabilitada o cuenta no vinculada)']);
      await revokeAllSessions(ctx, target.id, actor.userId, 'Destitución');
      await invalidatePrincipal(ctx, target.id);
      return { before, after: { status: 'revoked', fivemUpdated } };
    }
    case 'suspend': {
      const until = input.suspendedUntil ? new Date(input.suspendedUntil) : null;
      if (until && until.getTime() <= Date.now()) throw new AppError(400, 'INVALID_DATE', 'La fecha de fin de suspensión debe ser futura.');
      await execute(ctx.db.intranet, "UPDATE intranet_users SET status = 'suspended', suspended_until = ?, status_reason = ? WHERE id = ?", [until, input.reason.slice(0, 500), target.id]);
      await execute(ctx.db.intranet, "INSERT INTO intranet_staff_history (user_id, action, reason, actor_id, correlation_id, detail) VALUES (?, 'suspend', ?, ?, ?, ?)",
        [target.id, input.reason, actor.userId, correlationId, until ? `Hasta ${until.toISOString()}` : 'Indefinida']);
      await revokeAllSessions(ctx, target.id, actor.userId, 'Suspensión temporal');
      await invalidatePrincipal(ctx, target.id);
      return { before, after: { status: 'suspended', until } };
    }
  }
}

/** El actor (aprobador) debe ser CEO, distinto del solicitante y del destinatario. */
export async function assertApprover(ctx: AppContext, approverId: number, requestedBy: number, targetUserId: number | null): Promise<void> {
  if (approverId === requestedBy) throw forbidden('No puedes aprobar tu propia solicitud.');
  if (targetUserId !== null && approverId === targetUserId) throw forbidden('No puedes aprobar una solicitud que te afecta.');
  const p = await loadPrincipal(ctx, approverId, false);
  if (!p || p.grade !== 100 || !p.permissions.includes('approvals.resolve')) throw forbidden('Solo otro CEO puede aprobar esta solicitud.');
}
