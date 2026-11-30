import { generateToken, sha256Hex } from '@intranet/auth';
import { execute, queryOne } from '@intranet/database';
import type { AppContext } from './context.js';
import type { IpInfo } from './ip.js';

export interface SessionRow {
  id: string;
  user_id: number;
  method: 'password' | 'discord';
  mfa_verified: number;
  created_at: Date;
  last_seen_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
}

/** Crea una sesión: el token se entrega al navegador y solo su SHA-256 se guarda en la BD. */
export async function createSession(ctx: AppContext, p: {
  userId: number; method: 'password' | 'discord'; mfaVerified: boolean; ip: IpInfo; userAgent: string | null; ttlHours: number;
}): Promise<{ token: string; id: string; expiresAt: Date }> {
  const token = generateToken(32);
  const id = sha256Hex(token);
  const expiresAt = new Date(Date.now() + p.ttlHours * 3600_000);
  await execute(
    ctx.db.intranet,
    `INSERT INTO intranet_auth_sessions (id, user_id, method, mfa_verified, expires_at, ip_masked, ip_enc, country, user_agent)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [id, p.userId, p.method, p.mfaVerified ? 1 : 0, expiresAt, p.ip.masked, p.ip.enc, p.ip.country, p.userAgent],
  );
  return { token, id, expiresAt };
}

/** Valida un token: existencia, revocación, expiración absoluta e inactividad. */
export async function validateSession(ctx: AppContext, token: string): Promise<SessionRow | null> {
  if (!/^[a-z2-7]{40,64}$/.test(token)) return null;
  const id = sha256Hex(token);
  const s = await queryOne<SessionRow>(ctx.db.intranet, 'SELECT * FROM intranet_auth_sessions WHERE id = ?', [id]);
  if (!s || s.revoked_at) return null;
  const now = Date.now();
  if (new Date(s.expires_at).getTime() <= now) return null;
  if (now - new Date(s.last_seen_at).getTime() > ctx.cfg.SESSION_IDLE_MINUTES * 60_000) {
    await revokeSession(ctx, id, null, 'Inactividad');
    return null;
  }
  // Actualiza last_seen como máximo una vez por minuto.
  if (now - new Date(s.last_seen_at).getTime() > 60_000) {
    await execute(ctx.db.intranet, 'UPDATE intranet_auth_sessions SET last_seen_at = UTC_TIMESTAMP(3) WHERE id = ?', [id]);
  }
  return s;
}

export async function revokeSession(ctx: AppContext, sessionId: string, by: number | null, reason: string): Promise<boolean> {
  const r = await execute(
    ctx.db.intranet,
    'UPDATE intranet_auth_sessions SET revoked_at = UTC_TIMESTAMP(3), revoked_by = ?, revoked_reason = ? WHERE id = ? AND revoked_at IS NULL',
    [by, reason.slice(0, 255), sessionId],
  );
  return r.affectedRows > 0;
}

/** Revoca todas las sesiones de un usuario (destitución, cambio de contraseña, etc.). */
export async function revokeAllSessions(ctx: AppContext, userId: number, by: number | null, reason: string, exceptId?: string): Promise<number> {
  const r = await execute(
    ctx.db.intranet,
    `UPDATE intranet_auth_sessions SET revoked_at = UTC_TIMESTAMP(3), revoked_by = ?, revoked_reason = ?
      WHERE user_id = ? AND revoked_at IS NULL ${exceptId ? 'AND id <> ?' : ''}`,
    exceptId ? [by, reason.slice(0, 255), userId, exceptId] : [by, reason.slice(0, 255), userId],
  );
  ctx.realtime.disconnectUser(userId, reason);
  return r.affectedRows;
}

export async function markSessionMfa(ctx: AppContext, sessionId: string): Promise<void> {
  await execute(ctx.db.intranet, 'UPDATE intranet_auth_sessions SET mfa_verified = 1 WHERE id = ?', [sessionId]);
}
