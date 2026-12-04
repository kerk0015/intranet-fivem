import { execute, queryOne } from '@intranet/database';
import { normalizeIdentifierList } from '@intranet/shared';
import type { AppContext } from './context.js';
import { DISCORD_COLORS, queueDiscord } from './discord.js';

/**
 * Reportes en tiempo real. El recurso de reportes de FiveM los guarda solo en memoria; el bridge los informa
 * (report_created / report_attended / report_deleted) y aquí se persisten en `intranet_reports` + historial.
 */
export type ReportEventType = 'created' | 'taken' | 'reply' | 'transfer' | 'status' | 'note' | 'closed' | 'reopened' | 'ingame_attended' | 'ingame_deleted' | 'delivery';

export async function addReportEvent(ctx: AppContext, reportId: number, type: ReportEventType, actor: { userId?: number | null; label?: string | null }, body: string | null, data?: unknown): Promise<void> {
  await execute(ctx.db.intranet,
    'INSERT INTO intranet_report_events (report_id, type, actor_user_id, actor_label, body, data) VALUES (?,?,?,?,?,?)',
    [reportId, type, actor.userId ?? null, actor.label ?? null, body, data === undefined ? null : JSON.stringify(data)]);
}

export function emitReport(ctx: AppContext, id: number, status: string, event: string): void {
  ctx.realtime.toPermission('reports.view', 'report:update', { id, status, event });
}

export interface ReportCreatedEvent {
  externalKey: string; externalId?: number | null; serverId: number; name: string; characterName?: string | null; characterIdentifier?: string | null;
  identifiers: string[]; category?: string | null; message: string;
}

export async function ingestReportCreated(ctx: AppContext, ev: ReportCreatedEvent): Promise<void> {
  const ids = normalizeIdentifierList(ev.identifiers);
  // Identificador del personaje (users.identifier) si ESX lo informó; si no, la licencia.
  const charId = ev.characterIdentifier && /^(char\d+:)?[a-f0-9]{40}$/i.test(ev.characterIdentifier) ? ev.characterIdentifier.replace(/^char\d+:/i, '').toLowerCase() : null;
  const identifier = charId ?? ids.find((i) => i.type === 'license')?.value ?? null;
  const res = await execute(ctx.db.intranet,
    `INSERT IGNORE INTO intranet_reports (external_key, external_id, reporter_identifier, reporter_name, character_name, reporter_server_id, category, message)
     VALUES (?,?,?,?,?,?,?,?)`,
    [ev.externalKey, ev.externalId ?? null, identifier, ev.name, ev.characterName ?? null, ev.serverId, ev.category || null, ev.message]);
  if (!res.affectedRows) return; // ya registrado (reintento del bridge)
  const id = Number(res.insertId);
  await addReportEvent(ctx, id, 'created', { label: ev.name }, ev.message, { category: ev.category ?? null, serverId: ev.serverId });
  emitReport(ctx, id, 'pending', 'created');
  await queueDiscord(ctx, 'reports', `report:${ev.externalKey}:created`, {
    title: `Nuevo reporte #${id}`,
    description: ev.message,
    color: DISCORD_COLORS.warning,
    fields: [
      { name: 'Jugador', value: `${ev.name} (ID ${ev.serverId})`, inline: true },
      { name: 'Personaje', value: ev.characterName ?? '—', inline: true },
      { name: 'Categoría', value: ev.category || '—', inline: true },
    ],
  });
}

export async function ingestReportIngame(ctx: AppContext, kind: 'attended' | 'deleted', externalKey: string, staffName: string | null, staffUserId: number | null): Promise<void> {
  const r = await queryOne<{ id: number; status: string }>(ctx.db.intranet, 'SELECT id, status FROM intranet_reports WHERE external_key = ?', [externalKey]);
  if (!r) return;
  const id = Number(r.id);
  if (kind === 'attended') {
    // Atendido en el juego: pasa a "en atención" (el cierre/resolución se decide en la intranet o desde el juego al borrarlo).
    await execute(ctx.db.intranet,
      `UPDATE intranet_reports SET ingame_staff_name = ?, status = IF(status = 'pending', 'in_progress', status),
              taken_at = COALESCE(taken_at, UTC_TIMESTAMP(3)), assigned_to = COALESCE(assigned_to, ?) WHERE id = ?`, [staffName, staffUserId, id]);
    await addReportEvent(ctx, id, 'ingame_attended', { userId: staffUserId, label: staffName }, null);
  } else {
    await execute(ctx.db.intranet,
      `UPDATE intranet_reports SET status = IF(status IN ('resolved','closed'), status, 'closed'), closed_at = COALESCE(closed_at, UTC_TIMESTAMP(3)),
              closed_by = COALESCE(closed_by, ?), close_reason = COALESCE(close_reason, 'Eliminado desde el juego') WHERE id = ?`, [staffUserId, id]);
    await addReportEvent(ctx, id, 'ingame_deleted', { userId: staffUserId, label: staffName }, null);
  }
  const now = await queryOne<{ status: string }>(ctx.db.intranet, 'SELECT status FROM intranet_reports WHERE id = ?', [id]);
  emitReport(ctx, id, now?.status ?? r.status, kind);
}
