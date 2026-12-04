import { execute, query, queryOne } from '@intranet/database';
import { IC_STAFF_LEVELS, MAFIA_LEVELS, asJson, type BridgeActionType } from '@intranet/shared';
import type { AppContext } from './context.js';
import { DISCORD_COLORS, queueDiscord } from './discord.js';

/**
 * Seguimiento de las operaciones administrativas ejecutadas en FiveM a través del bridge.
 * Una operación SOLO se marca como completada cuando FiveM informa el resultado (`/api/bridge/actions/:id/result`).
 * Si la acción expira o falla, la operación queda `expired`/`failed` con el motivo.
 */
export interface ActionOutcome {
  id: string;
  type: BridgeActionType;
  status: 'completed' | 'failed';
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  error: string | null;
  requestedBy: number;
  requestedByName: string | null;
  targetIdentifier: string | null;
}

const CHARACTER_KINDS: Partial<Record<BridgeActionType, string>> = {
  give_coins: 'coins', clear_inventory: 'clear_inventory', give_vehicle: 'vehicle', jail: 'jail', unjail: 'unjail', set_staff_rank: 'staff_rank',
};
const MAFIA_TYPES = new Set<BridgeActionType>(['mafia_create', 'mafia_update', 'mafia_member_set', 'mafia_member_remove', 'mafia_vehicle_add', 'mafia_vehicle_remove', 'mafia_stash_item']);

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

/** Procesa el resultado de una acción del bridge (idempotente: solo actúa sobre filas `pending`). */
export async function onActionResult(ctx: AppContext, a: ActionOutcome): Promise<void> {
  const ok = a.status === 'completed';
  const p = a.payload;
  const staff = a.requestedByName ?? `Usuario #${a.requestedBy}`;

  if (CHARACTER_KINDS[a.type]) {
    await execute(ctx.db.intranet,
      `UPDATE intranet_character_operations SET status = ?, balance_before = COALESCE(?, balance_before), balance_after = COALESCE(?, balance_after),
         details = JSON_MERGE_PATCH(COALESCE(details, '{}'), ?), error = ?, finished_at = UTC_TIMESTAMP(3)
       WHERE action_id = ? AND status = 'pending'`,
      [ok ? 'completed' : 'failed', num(a.result?.['before']), num(a.result?.['after']), JSON.stringify({ result: a.result ?? null }), a.error, a.id]);
  }

  if (a.type === 'jail' || a.type === 'unjail') {
    const recordId = num(p['recordId']);
    if (recordId) {
      if (a.type === 'jail') {
        await execute(ctx.db.intranet,
          `UPDATE intranet_jail_records SET status = ?, error = ?, jailed_at = IF(? = 'active', UTC_TIMESTAMP(3), jailed_at),
             release_at = IF(? = 'active', DATE_ADD(UTC_TIMESTAMP(3), INTERVAL minutes MINUTE), NULL)
           WHERE id = ? AND status = 'pending'`,
          [ok ? 'active' : 'failed', a.error, ok ? 'active' : 'failed', ok ? 'active' : 'failed', recordId]);
      } else if (ok) {
        await execute(ctx.db.intranet,
          "UPDATE intranet_jail_records SET status = 'released', released_at = UTC_TIMESTAMP(3), error = NULL WHERE id = ? AND status = 'active' AND release_action_id = ?",
          [recordId, a.id]);
      } else {
        // La liberación falló: el registro sigue activo; se limpia la acción de liberación para permitir reintentar.
        await execute(ctx.db.intranet,
          'UPDATE intranet_jail_records SET release_action_id = NULL, released_by = NULL, release_reason = NULL, error = ? WHERE id = ? AND release_action_id = ?',
          [a.error, recordId, a.id]);
      }
    }
  }

  if (MAFIA_TYPES.has(a.type)) {
    await execute(ctx.db.intranet,
      `UPDATE intranet_mafia_history SET status = ?, before_data = COALESCE(?, before_data), after_data = COALESCE(?, after_data), error = ?, finished_at = UTC_TIMESTAMP(3)
       WHERE action_id = ? AND status = 'pending'`,
      [ok ? 'completed' : 'failed', a.result?.['before'] ? JSON.stringify(a.result['before']) : null, a.result?.['after'] ? JSON.stringify(a.result['after']) : null, a.error, a.id]);
    await ctx.kv.del('cache:mafias'); // la lista de mafias se relee de mrv_mafias con el cambio aplicado
  }

  if (a.type === 'report_reply' || a.type === 'report_close') {
    // El evento 'reply' / 'closed' creado al solicitar la acción guarda el id de la acción.
    const row = await queryOne<{ report_id: number }>(ctx.db.intranet,
      "SELECT report_id FROM intranet_report_events WHERE type IN ('reply','closed') AND JSON_VALUE(data, '$.actionId') = ? LIMIT 1", [a.id]);
    const rid = row ? Number(row.report_id) : null;
    if (rid) {
      await execute(ctx.db.intranet, "INSERT INTO intranet_report_events (report_id, type, actor_label, body, data) VALUES (?, 'delivery', 'FiveM', ?, ?)",
        [rid, ok ? (a.type === 'report_reply' ? 'Respuesta entregada en el juego' : 'Reporte cerrado en el juego') : `No se pudo entregar en el juego: ${a.error ?? 'error desconocido'}`,
          JSON.stringify({ actionId: a.id, delivered: ok })]);
      ctx.realtime.toPermission('reports.view', 'report:update', { id: rid });
    }
  }

  // Notificación a Discord (solo resultados reales; deduplicada por id de acción).
  const fields = (list: [string, string | number | null | undefined][]) => list.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([name, value]) => ({ name, value: String(value), inline: true }));
  const color = ok ? DISCORD_COLORS.success : DISCORD_COLORS.danger;
  const result = ok ? 'Completada' : `Fallida: ${a.error ?? 'error desconocido'}`;
  const target = a.targetIdentifier ? `${a.targetIdentifier.slice(0, 8)}…` : null;
  switch (a.type) {
    case 'give_coins':
      await queueDiscord(ctx, 'economy', `action:${a.id}`, { title: 'Entrega de coins', color, fields: fields([['Staff', staff], ['Personaje', target], ['Cantidad', String(p['amount'])], ['Saldo', ok ? `${num(a.result?.['before']) ?? '?'} → ${num(a.result?.['after']) ?? '?'}` : null], ['Resultado', result], ['Motivo', String(p['reason'] ?? '')]]) });
      break;
    case 'give_vehicle':
      await queueDiscord(ctx, 'vehicles', `action:${a.id}`, { title: 'Entrega de vehículo', color, fields: fields([['Staff', staff], ['Personaje', target], ['Modelo', String(p['model'])], ['Matrícula', String(p['plate'])], ['Resultado', result]]) });
      break;
    case 'clear_inventory':
      await queueDiscord(ctx, 'inventory', `action:${a.id}`, { title: 'Limpieza de inventario', color: ok ? DISCORD_COLORS.warning : color, fields: fields([['Staff', staff], ['Personaje', target], ['Stashes personales', p['includeStashes'] ? 'Sí' : 'No'], ['Resultado', result], ['Motivo', String(p['reason'] ?? '')]]) });
      break;
    case 'jail':
    case 'unjail':
      await queueDiscord(ctx, 'sanctions', `action:${a.id}`, { title: a.type === 'jail' ? 'Envío a prisión' : 'Liberación de prisión', color: ok ? (a.type === 'jail' ? DISCORD_COLORS.warning : DISCORD_COLORS.success) : color, fields: fields([['Staff', staff], ['Personaje', target], ['Duración', a.type === 'jail' ? `${String(p['minutes'])} min` : null], ['Resultado', result], ['Motivo', String(p['reason'] ?? '')]]) });
      break;
    case 'set_staff_rank': {
      const lvl = num(p['level']) ?? 0;
      await queueDiscord(ctx, 'staff', `action:${a.id}`, { title: lvl === 0 ? 'Retiro de rango administrativo' : 'Cambio de rango administrativo', color, fields: fields([['Staff', staff], ['Persona', target], ['Rango', `${IC_STAFF_LEVELS[num(a.result?.['before']) ?? -1] ?? '?'} → ${IC_STAFF_LEVELS[lvl] ?? lvl}`], ['Resultado', result]]) });
      break;
    }
    case 'mafia_create':
      await queueDiscord(ctx, 'mafias', `action:${a.id}`, { title: 'Mafia creada', color, fields: fields([['Staff', staff], ['Mafia', String(p['name'])], ['Nivel', MAFIA_LEVELS[num(p['level']) ?? 0] ?? String(p['level'])], ['Resultado', result]]) });
      break;
    case 'mafia_update': case 'mafia_member_set': case 'mafia_member_remove': case 'mafia_vehicle_add': case 'mafia_vehicle_remove': case 'mafia_stash_item':
      await queueDiscord(ctx, 'mafias', `action:${a.id}`, { title: `Mafia modificada (${a.type.replace('mafia_', '').replace('_', ' ')})`, color, fields: fields([['Staff', staff], ['Mafia', String(p['name'])], ['Detalle', mafiaDetail(a.type, p)], ['Resultado', result]]) });
      break;
    case 'ban': case 'unban':
      await queueDiscord(ctx, 'sanctions', `action:${a.id}`, { title: a.type === 'ban' ? 'Baneo aplicado' : 'Baneo revocado', color, fields: fields([['Staff', staff], ['Objetivo', target ?? String(p['banId'] ?? '')], ['Resultado', result], ['Motivo', String(p['reason'] ?? '')]]) });
      break;
    default: break;
  }
}

function mafiaDetail(type: BridgeActionType, p: Record<string, unknown>): string {
  switch (type) {
    case 'mafia_member_set': return `${String(p['memberName'])} → ${p['rank'] === 1 ? 'Jefe' : 'Miembro'}`;
    case 'mafia_member_remove': return `Integrante ${String(p['identifier']).slice(0, 8)}…`;
    case 'mafia_vehicle_add': return `+ ${String(p['model'])}`;
    case 'mafia_vehicle_remove': return `− ${String(p['model'])}`;
    case 'mafia_stash_item': return `${Number(p['count']) > 0 ? '+' : ''}${String(p['count'])} ${String(p['item'])} (${p['stash'] === 'boss' ? 'depósito del jefe' : 'depósito'})`;
    default: return 'Configuración';
  }
}

/** Marca como expiradas/fallidas las operaciones cuya acción terminó sin resultado de FiveM. */
export async function reconcileOperations(ctx: AppContext): Promise<void> {
  const stale = await query<{ id: string; status: string; error: string | null }>(ctx.db.intranet,
    `SELECT q.id, q.status, q.error FROM intranet_action_queue q
      WHERE q.status IN ('expired','failed') AND q.finished_at > DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 DAY)
        AND (EXISTS (SELECT 1 FROM intranet_character_operations o WHERE o.action_id = q.id AND o.status = 'pending')
          OR EXISTS (SELECT 1 FROM intranet_mafia_history m WHERE m.action_id = q.id AND m.status = 'pending')
          OR EXISTS (SELECT 1 FROM intranet_jail_records j WHERE (j.jail_action_id = q.id AND j.status = 'pending') OR (j.release_action_id = q.id AND j.status = 'active')))`);
  for (const s of stale) {
    const st = s.status === 'expired' ? 'expired' : 'failed';
    const err = s.error ?? 'Sin respuesta de FiveM';
    await execute(ctx.db.intranet, "UPDATE intranet_character_operations SET status = ?, error = ?, finished_at = UTC_TIMESTAMP(3) WHERE action_id = ? AND status = 'pending'", [st, err, s.id]);
    await execute(ctx.db.intranet, "UPDATE intranet_mafia_history SET status = ?, error = ?, finished_at = UTC_TIMESTAMP(3) WHERE action_id = ? AND status = 'pending'", [st, err, s.id]);
    await execute(ctx.db.intranet, "UPDATE intranet_jail_records SET status = 'failed', error = ? WHERE jail_action_id = ? AND status = 'pending'", [err, s.id]);
    await execute(ctx.db.intranet, 'UPDATE intranet_jail_records SET release_action_id = NULL, released_by = NULL, release_reason = NULL, error = ? WHERE release_action_id = ? AND status = \'active\'', [err, s.id]);
  }
  // Condenas cumplidas: el recurso de prisión libera por su cuenta; aquí solo se refleja el estado.
  await execute(ctx.db.intranet, "UPDATE intranet_jail_records SET status = 'released', released_at = release_at, release_reason = 'Condena cumplida' WHERE status = 'active' AND release_at IS NOT NULL AND release_at < UTC_TIMESTAMP(3) AND release_action_id IS NULL");
}

/** Lee el resultado parseado de una acción (para respuestas de API). */
export function parseActionResult(v: unknown): Record<string, unknown> | null {
  const j = asJson<Record<string, unknown>>(v);
  return j && typeof j === 'object' ? j : null;
}
