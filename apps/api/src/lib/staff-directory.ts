import { query, queryList } from '@intranet/database';
import { canonicalGrade, type CanonicalGrade } from '@intranet/shared';
import type { AppContext } from './context.js';

export interface StaffDirectoryEntry {
  id: number;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  discordId: string | null;
  status: string;
  grade: CanonicalGrade;
  rawGrade: number;
  bmAdminUserId: number | null;
  bmActive: boolean | null;
  steamHex: string | null;
  supervisorId: number | null;
  joinedAt: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}

/** Lista las cuentas internas con su grado efectivo, resolviendo bm_admin_users en una sola consulta (sin N+1). */
export async function listStaff(ctx: AppContext): Promise<StaffDirectoryEntry[]> {
  const users = await query<{
    id: number; username: string; display_name: string; avatar_url: string | null; discord_id: string | null; status: string;
    base_grade: number; bm_admin_user_id: number | null; supervisor_id: number | null; joined_at: string | null;
    last_login_at: Date | null; created_at: Date;
  }>(ctx.db.intranet, `SELECT id, username, display_name, avatar_url, discord_id, status, base_grade, bm_admin_user_id, supervisor_id,
      DATE_FORMAT(joined_at, '%Y-%m-%d') AS joined_at, last_login_at, created_at FROM intranet_users ORDER BY display_name`);
  const bmIds = users.map((u) => u.bm_admin_user_id).filter((x): x is number => x !== null);
  const bm = new Map<number, { grade: number; active: number; steam_id: string | null }>();
  if (bmIds.length) {
    const rows = await queryList<{ id: number; grade: number; active: number; steam_id: string | null }>(
      ctx.db.fivem, 'SELECT id, grade, active, steam_id FROM bm_admin_users WHERE id IN (?)', [bmIds],
    );
    rows.forEach((r) => bm.set(Number(r.id), { grade: Number(r.grade ?? 0), active: Number(r.active ?? 0), steam_id: r.steam_id }));
  }
  return users.map((u) => {
    const b = u.bm_admin_user_id !== null ? bm.get(Number(u.bm_admin_user_id)) : undefined;
    const raw = u.bm_admin_user_id !== null ? (b?.grade ?? 0) : Number(u.base_grade);
    const active = u.bm_admin_user_id !== null ? b?.active === 1 : null;
    return {
      id: Number(u.id), username: u.username, displayName: u.display_name, avatarUrl: u.avatar_url, discordId: u.discord_id,
      status: u.status, rawGrade: raw, grade: active === false ? 0 : canonicalGrade(raw), bmAdminUserId: u.bm_admin_user_id,
      bmActive: active, steamHex: b?.steam_id ?? null, supervisorId: u.supervisor_id, joinedAt: u.joined_at,
      lastLoginAt: u.last_login_at, createdAt: u.created_at,
    };
  });
}

export async function listActiveUsersWithGrade(ctx: AppContext): Promise<{ id: number; grade: CanonicalGrade }[]> {
  return (await listStaff(ctx)).filter((s) => s.status === 'active' && s.grade > 0).map((s) => ({ id: s.id, grade: s.grade }));
}
