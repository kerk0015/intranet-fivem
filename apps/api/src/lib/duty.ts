import { query, queryList } from '@intranet/database';
import type { AppContext } from './context.js';
import { hasFivemTable } from './schema.js';

export interface DutyInterval { source: 'intranet' | 'bridge' | 'manual' | 'staff_bitacora' | 'discord_bitacora'; start: Date; end: Date | null; id: string }

/** Identificadores externos de un usuario (para leer bitácoras existentes sin duplicarlas). */
export async function externalIds(ctx: AppContext, userId: number): Promise<{ discord: string | null; values: string[] }> {
  const u = await queryList<{ discord_id: string | null }>(ctx.db.intranet, 'SELECT discord_id FROM intranet_users WHERE id = ?', [userId]);
  const links = await query<{ type: string; value: string }>(ctx.db.intranet, 'SELECT type, value FROM intranet_identity_links WHERE user_id = ?', [userId]);
  const discord = u[0]?.discord_id ?? links.find((l) => l.type === 'discord')?.value ?? null;
  return { discord, values: [...new Set([...(discord ? [discord] : []), ...links.map((l) => l.value)])] };
}

/**
 * Sesiones de servicio de todas las fuentes:
 *  - intranet_duty_sessions (manual / bridge)
 *  - staff_bitacora (tabla existente; staff_id comparado con identificadores verificados)
 *  - discord_bitacora_sessions (bot de Discord; discord_id verificado)
 * El total se calcula fusionando intervalos solapados para no contar dos veces la misma sesión.
 */
export async function loadDutyIntervals(ctx: AppContext, userId: number, from: Date, to: Date): Promise<DutyInterval[]> {
  const out: DutyInterval[] = [];
  const own = await query<{ id: number; source: DutyInterval['source']; started_at: Date; ended_at: Date | null }>(ctx.db.intranet,
    'SELECT id, source, started_at, ended_at FROM intranet_duty_sessions WHERE user_id = ? AND started_at < ? AND COALESCE(ended_at, UTC_TIMESTAMP(3)) > ?', [userId, to, from]);
  own.forEach((r) => out.push({ source: r.source, start: new Date(r.started_at), end: r.ended_at ? new Date(r.ended_at) : null, id: `intranet:${r.id}` }));
  const ext = await externalIds(ctx, userId);
  if (ext.values.length && (await hasFivemTable(ctx, 'staff_bitacora'))) {
    const sb = await queryList<{ id: number; start_time: Date; end_time: Date | null }>(ctx.db.fivem,
      'SELECT id, start_time, end_time FROM staff_bitacora WHERE staff_id IN (?) AND start_time < ? AND COALESCE(end_time, UTC_TIMESTAMP()) > ?', [ext.values, to, from]);
    sb.forEach((r) => out.push({ source: 'staff_bitacora', start: new Date(r.start_time), end: r.end_time ? new Date(r.end_time) : null, id: `staff_bitacora:${r.id}` }));
  }
  if (ext.discord && (await hasFivemTable(ctx, 'discord_bitacora_sessions'))) {
    const db = await query<{ id: number; start_time: Date; end_time: Date | null }>(ctx.db.fivem,
      'SELECT id, start_time, end_time FROM discord_bitacora_sessions WHERE discord_id = ? AND start_time < ? AND COALESCE(end_time, UTC_TIMESTAMP()) > ?', [ext.discord, to, from]);
    db.forEach((r) => out.push({ source: 'discord_bitacora', start: new Date(r.start_time), end: r.end_time ? new Date(r.end_time) : null, id: `discord:${r.id}` }));
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Segundos totales sin solapamientos, recortados al rango [from, to]. */
export function mergedSeconds(intervals: readonly DutyInterval[], from: Date, to: Date, now = new Date()): number {
  const segs = intervals
    .map((i) => [Math.max(i.start.getTime(), from.getTime()), Math.min((i.end ?? now).getTime(), to.getTime())] as const)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  let total = 0;
  let cur: [number, number] | null = null;
  for (const [a, b] of segs) {
    if (!cur || a > cur[1]) { if (cur) total += cur[1] - cur[0]; cur = [a, b]; }
    else cur[1] = Math.max(cur[1], b);
  }
  if (cur) total += cur[1] - cur[0];
  return Math.round(total / 1000);
}

export function periodBounds(now = new Date()) {
  const day = new Date(now.getTime() - 86400_000);
  const week = new Date(now.getTime() - 7 * 86400_000);
  const month = new Date(now.getTime() - 30 * 86400_000);
  return { day, week, month, now };
}
