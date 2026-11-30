import { query, queryOne } from '@intranet/database';
import { canonicalGrade, resolvePermissions, type CanonicalGrade, type PermissionKey } from '@intranet/shared';
import type { AppContext } from './context.js';

export interface IntranetUserRow {
  id: number;
  username: string;
  display_name: string;
  password_hash: string | null;
  must_change_password: number;
  status: 'active' | 'suspended' | 'revoked';
  suspended_until: Date | null;
  base_grade: number;
  bm_admin_user_id: number | null;
  discord_id: string | null;
  avatar_url: string | null;
  totp_enabled: number;
  totp_secret_enc: string | null;
  failed_attempts: number;
  locked_until: Date | null;
  theme: string;
  timezone: string;
}

export interface Principal {
  userId: number;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  discordId: string | null;
  /** Grado efectivo canónico (bm_admin_users.grade si está vinculado). */
  grade: CanonicalGrade;
  rawGrade: number;
  gradeSource: 'bm_admin_users' | 'intranet';
  permissions: PermissionKey[];
  departments: { id: number; key: string; name: string; role: 'lead' | 'member' }[];
  active: boolean;
  inactiveReason: string | null;
  totpEnabled: boolean;
  mustChangePassword: boolean;
  theme: string;
  timezone: string;
}

const cacheKey = (id: number) => `principal:${id}`;
const PRINCIPAL_TTL = 15; // segundos: un cambio en bm_admin_users se refleja como máximo en 15 s

export async function invalidatePrincipal(ctx: AppContext, userId: number): Promise<void> {
  await ctx.kv.del(cacheKey(userId));
}

export async function getUserRow(ctx: AppContext, userId: number): Promise<IntranetUserRow | null> {
  return queryOne<IntranetUserRow>(ctx.db.intranet, 'SELECT * FROM intranet_users WHERE id = ?', [userId]);
}

/** Grado efectivo: bm_admin_users es la fuente de verdad para cuentas vinculadas. */
export async function resolveGrade(ctx: AppContext, user: Pick<IntranetUserRow, 'bm_admin_user_id' | 'base_grade'>): Promise<{
  raw: number; grade: CanonicalGrade; source: Principal['gradeSource']; bmActive: boolean | null;
}> {
  if (user.bm_admin_user_id !== null) {
    const bm = await queryOne<{ grade: number | null; active: number | null }>(
      ctx.db.fivem, 'SELECT grade, active FROM bm_admin_users WHERE id = ?', [user.bm_admin_user_id],
    );
    if (!bm) return { raw: 0, grade: 0, source: 'bm_admin_users', bmActive: false };
    const raw = Number(bm.grade ?? 0);
    return { raw, grade: bm.active === 1 ? canonicalGrade(raw) : 0, source: 'bm_admin_users', bmActive: bm.active === 1 };
  }
  return { raw: user.base_grade, grade: canonicalGrade(user.base_grade), source: 'intranet', bmActive: null };
}

export async function loadPrincipal(ctx: AppContext, userId: number, useCache = true): Promise<Principal | null> {
  if (useCache) {
    const cached = await ctx.kv.get(cacheKey(userId));
    if (cached) return JSON.parse(cached) as Principal;
  }
  const user = await getUserRow(ctx, userId);
  if (!user) return null;
  const g = await resolveGrade(ctx, user);

  const rolePerms = await query<{ permission_key: string }>(
    ctx.db.intranet,
    `SELECT DISTINCT rp.permission_key FROM intranet_role_permissions rp
       JOIN intranet_roles r ON r.id = rp.role_id
      WHERE r.grade = ? OR r.id IN (SELECT role_id FROM intranet_user_roles WHERE user_id = ?)`,
    [g.grade, userId],
  );
  const overrides = await query<{ permission_key: string; effect: 'allow' | 'deny' }>(
    ctx.db.intranet, 'SELECT permission_key, effect FROM intranet_user_permissions WHERE user_id = ?', [userId],
  );
  const departments = await query<{ id: number; key: string; name: string; role: 'lead' | 'member' }>(
    ctx.db.intranet,
    `SELECT d.id, d.\`key\`, d.name, m.role FROM intranet_department_members m
       JOIN intranet_departments d ON d.id = m.department_id WHERE m.user_id = ? AND d.active = 1 ORDER BY d.sort_order`,
    [userId],
  );

  let active = user.status === 'active';
  let inactiveReason: string | null = active ? null : `Cuenta ${user.status === 'suspended' ? 'suspendida' : 'revocada'}`;
  if (user.status === 'suspended' && user.suspended_until && new Date(user.suspended_until).getTime() < Date.now()) {
    active = true;
    inactiveReason = null;
  }
  if (g.bmActive === false) {
    active = false;
    inactiveReason = 'Cuenta administrativa inactiva en bm_admin_users';
  }
  if (g.grade === 0 && active) {
    active = false;
    inactiveReason = 'Sin grado administrativo (grado 0)';
  }
  const perms = active
    ? resolvePermissions({ grade: g.grade, rolePermissions: rolePerms.map((r) => r.permission_key), overrides: overrides.map((o) => ({ permission: o.permission_key, effect: o.effect })) })
    : new Set<PermissionKey>();

  const principal: Principal = {
    userId: user.id,
    username: user.username,
    displayName: user.display_name,
    avatarUrl: user.avatar_url,
    discordId: user.discord_id,
    grade: g.grade,
    rawGrade: g.raw,
    gradeSource: g.source,
    permissions: [...perms].sort(),
    departments,
    active,
    inactiveReason,
    totpEnabled: user.totp_enabled === 1,
    mustChangePassword: user.must_change_password === 1,
    theme: user.theme,
    timezone: user.timezone,
  };
  await ctx.kv.set(cacheKey(userId), JSON.stringify(principal), PRINCIPAL_TTL);
  return principal;
}

export function hasPermission(p: Principal, perm: PermissionKey): boolean {
  return p.active && p.permissions.includes(perm);
}

/** Número de cuentas CEO activas (protección de la última cuenta CEO). */
export async function countActiveCeos(ctx: AppContext): Promise<number> {
  const users = await query<{ id: number; bm_admin_user_id: number | null; base_grade: number; status: string }>(
    ctx.db.intranet, "SELECT id, bm_admin_user_id, base_grade, status FROM intranet_users WHERE status = 'active'",
  );
  const bmIds = users.map((u) => u.bm_admin_user_id).filter((x): x is number => x !== null);
  const bmMap = new Map<number, { grade: number; active: number }>();
  if (bmIds.length) {
    const rows = await query<{ id: number; grade: number; active: number }>(
      ctx.db.fivem, `SELECT id, grade, active FROM bm_admin_users WHERE id IN (${bmIds.map(() => '?').join(',')})`, bmIds,
    );
    rows.forEach((r) => bmMap.set(Number(r.id), { grade: Number(r.grade), active: Number(r.active) }));
  }
  return users.filter((u) => {
    if (u.bm_admin_user_id === null) return canonicalGrade(u.base_grade) === 100;
    const bm = bmMap.get(u.bm_admin_user_id);
    return bm !== undefined && bm.active === 1 && canonicalGrade(bm.grade) === 100;
  }).length;
}
