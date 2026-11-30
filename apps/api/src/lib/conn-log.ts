import { execute } from '@intranet/database';
import type { AppContext } from './context.js';
import type { IpInfo } from './ip.js';

export type ConnEvent =
  | 'login_success' | 'login_failed' | 'mfa_required' | 'mfa_failed' | 'locked' | 'logout' | 'session_revoked'
  | 'password_changed' | 'password_reset' | 'oauth_denied' | 'oauth_linked' | 'mfa_enabled' | 'mfa_disabled';

export async function logConnection(ctx: AppContext, e: {
  userId: number | null; username?: string | null; event: ConnEvent; method?: 'password' | 'discord' | 'system';
  ip: IpInfo; userAgent: string | null; detail?: string | null;
}): Promise<void> {
  await execute(
    ctx.db.intranet,
    `INSERT INTO intranet_connection_logs (user_id, username_attempted, event, method, ip_masked, ip_hash, ip_enc, country, user_agent, detail)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [e.userId, e.username?.slice(0, 64) ?? null, e.event, e.method ?? 'password', e.ip.masked, e.ip.hash, e.ip.enc, e.ip.country,
      e.userAgent, e.detail?.slice(0, 255) ?? null],
  );
  if (['locked', 'oauth_denied', 'mfa_failed'].includes(e.event)) {
    ctx.realtime.toPermission('security.view', 'notification:new', {
      id: 0, type: 'security', title: 'Alerta de seguridad', body: `${e.event} · ${e.username ?? 'desconocido'} · ${e.ip.masked}`,
      link: '/seguridad', createdAt: new Date().toISOString(),
    });
  }
}
