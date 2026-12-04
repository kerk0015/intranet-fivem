import { randomUUID } from 'node:crypto';
import { sha256Hex } from '@intranet/auth';
import { execute, queryOne } from '@intranet/database';
import { BRIDGE_ACTIONS, bridgeActionPayloadSchemas, canonicalGrade, type BridgeActionType } from '@intranet/shared';
import type { AppContext } from './context.js';
import { AppError, badRequest, conflict, forbidden } from './errors.js';
import { getServerStatus } from './live.js';
import type { Principal } from './principal.js';

/** admin_permissions: permiso explícito del grado (fila exacta; si no existe, se busca el grado definido inferior más cercano). */
export async function adminPermissionAllowed(ctx: AppContext, grade: number, permission: string): Promise<boolean> {
  const row = await queryOne<{ allowed: number }>(ctx.db.fivem,
    'SELECT allowed FROM admin_permissions WHERE permission = ? AND grade <= ? ORDER BY grade DESC LIMIT 1', [permission, grade]);
  return row?.allowed === 1;
}

/**
 * Encola una acción para el bridge. Garantías:
 *  - Lista cerrada de acciones con payload validado (sin comandos arbitrarios).
 *  - Permiso de la intranet (fivem.actions) + `admin_permissions` del grado del Staff.
 *  - Idempotencia: la misma acción sobre el mismo objetivo no se encola dos veces en 2 minutos.
 */
export async function enqueueAction(ctx: AppContext, p: Principal, type: BridgeActionType, rawPayload: unknown, reason: string, targetIdentifier: string | null,
  opts: { dedicated?: boolean; id?: string } = {}) {
  const def = BRIDGE_ACTIONS[type];
  if ('dedicated' in def && def.dedicated && !opts.dedicated) throw badRequest('Esta acción se solicita desde su apartado específico.', 'DEDICATED_ACTION');
  const payload = bridgeActionPayloadSchemas[type].safeParse(rawPayload);
  if (!payload.success) throw badRequest('Datos de la acción inválidos.', 'INVALID_ACTION_PAYLOAD', payload.error.issues);
  if (!p.permissions.includes('fivem.actions') || !p.permissions.includes(def.permission)) throw forbidden();
  if (canonicalGrade(p.grade) < def.minGrade) throw forbidden(`Se requiere grado ${def.minGrade} o superior.`);
  if (def.adminPermission && !(await adminPermissionAllowed(ctx, p.grade, def.adminPermission))) {
    throw forbidden(`Tu grado no tiene el permiso "${def.adminPermission}" en admin_permissions.`, 'ADMIN_PERMISSION_DENIED');
  }
  const status = await getServerStatus(ctx);
  if (!status.bridgeConnected) {
    throw new AppError(503, 'BRIDGE_OFFLINE', 'FiveM no está conectado: la acción no puede ejecutarse ahora.');
  }
  const window = Math.floor(Date.now() / 120_000);
  const idem = sha256Hex(`${type}|${targetIdentifier ?? ''}|${JSON.stringify(payload.data)}|${window}`);
  const existing = await queryOne<{ id: string; status: string }>(ctx.db.intranet, 'SELECT id, status FROM intranet_action_queue WHERE idempotency_key = ?', [idem]);
  if (existing) throw conflict(`Esta acción ya fue solicitada (estado: ${existing.status}).`, 'DUPLICATE_ACTION');
  const id = opts.id ?? randomUUID();
  await execute(ctx.db.intranet,
    `INSERT INTO intranet_action_queue (id, type, payload, target_identifier, idempotency_key, reason, requested_by, expires_at)
     VALUES (?,?,?,?,?,?,?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? MINUTE))`,
    [id, type, JSON.stringify(payload.data), targetIdentifier, idem, reason, p.userId, 5]);
  return { id, status: 'pending' as const };
}
