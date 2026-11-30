import { execute, query, queryList } from '@intranet/database';
import type { NotificationType } from '@intranet/shared';
import type { AppContext } from './context.js';

export interface NotifyInput {
  type: NotificationType;
  title: string;
  body?: string | null;
  link?: string | null;
}

/** Crea notificaciones persistentes y las emite en tiempo real, respetando preferencias. */
export async function notifyUsers(ctx: AppContext, userIds: readonly number[], n: NotifyInput): Promise<void> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return;
  const muted = await queryList<{ user_id: number }>(
    ctx.db.intranet, 'SELECT user_id FROM intranet_notification_preferences WHERE type = ? AND in_app = 0 AND user_id IN (?)', [n.type, ids],
  );
  const mutedSet = new Set(muted.map((m) => Number(m.user_id)));
  for (const uid of ids) {
    if (mutedSet.has(uid)) continue;
    const r = await execute(
      ctx.db.intranet, 'INSERT INTO intranet_notifications (user_id, type, title, body, link) VALUES (?,?,?,?,?)',
      [uid, n.type, n.title.slice(0, 150), n.body?.slice(0, 1000) ?? null, n.link ?? null],
    );
    ctx.realtime.toUser(uid, 'notification:new', {
      id: r.insertId, type: n.type, title: n.title, body: n.body ?? null, link: n.link ?? null, createdAt: new Date().toISOString(),
    });
  }
}

/** Notifica a todos los usuarios activos con un grado efectivo mínimo (grado intranet o bm_admin_users). */
export async function notifyByMinGrade(ctx: AppContext, minGrade: number, n: NotifyInput): Promise<void> {
  const { listActiveUsersWithGrade } = await import('./staff-directory.js');
  const users = await listActiveUsersWithGrade(ctx);
  await notifyUsers(ctx, users.filter((u) => u.grade >= minGrade).map((u) => u.id), n);
}

export async function notifyDepartment(ctx: AppContext, departmentId: number, n: NotifyInput): Promise<void> {
  const rows = await query<{ user_id: number }>(ctx.db.intranet, 'SELECT user_id FROM intranet_department_members WHERE department_id = ?', [departmentId]);
  await notifyUsers(ctx, rows.map((r) => Number(r.user_id)), n);
}
