import { execute, query } from '@intranet/database';
import type { AppContext } from './context.js';
import { getLivePlayers, getServerStatus } from './live.js';
import { flushDiscordOutbox } from './discord.js';
import { notifyByMinGrade } from './notify.js';
import { reconcileOperations } from './operations.js';
import { getNumberSetting } from './settings.js';
import { expireVipReservations } from './vip-redeem.js';

/**
 * Tareas periódicas en segundo plano (in-process; seguras con varias instancias gracias a locks en Redis):
 *  - Expiración de acciones del bridge no reclamadas.
 *  - Muestreo de estado del servidor (gráficos de conexiones por horario).
 *  - Detección de desconexión de FiveM y notificación.
 *  - Avisos de mafias próximas a vencer.
 *  - Purga por retención de datos de conexión.
 */
export function startBackgroundJobs(ctx: AppContext): () => void {
  const timers: NodeJS.Timeout[] = [];
  const every = (ms: number, name: string, fn: () => Promise<void>) => {
    const run = async () => {
      const lock = await ctx.kv.setNx(`job:lock:${name}`, '1', Math.max(5, Math.floor(ms / 1000) - 1));
      if (!lock) return;
      try { await fn(); } catch (err) { ctx.log.error({ err, job: name }, 'Fallo en tarea programada'); }
    };
    timers.push(setInterval(() => void run(), ms));
    setTimeout(() => void run(), 5_000);
  };

  every(30_000, 'expire-actions', async () => {
    // Pendientes que FiveM nunca reclamó: no se ejecutaron.
    // En ejecución sin confirmación tras 15 min: el resultado es desconocido y se marca como tal (nunca como exitosa).
    const expired = await query<{ id: string; requested_by: number; type: string; status: string }>(ctx.db.intranet,
      `SELECT id, requested_by, type, status FROM intranet_action_queue
        WHERE (status = 'pending' AND expires_at < UTC_TIMESTAMP(3)) OR (status = 'executing' AND claimed_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 15 MINUTE))`);
    for (const a of expired) {
      const msg = a.status === 'pending' ? 'Expiró sin ser ejecutada por FiveM' : 'FiveM no confirmó el resultado: verificar en el servidor antes de reintentar';
      await execute(ctx.db.intranet, "UPDATE intranet_action_queue SET status = 'expired', finished_at = UTC_TIMESTAMP(3), error = ? WHERE id = ? AND status = ?", [msg, a.id, a.status]);
      ctx.realtime.toUser(a.requested_by, 'action:update', { id: a.id, status: 'expired', error: msg });
    }
  });

  every(60_000, 'sample-server', async () => {
    const status = await getServerStatus(ctx);
    const players = await getLivePlayers(ctx);
    const minute = new Date(Math.floor(Date.now() / 60_000) * 60_000);
    await execute(ctx.db.intranet,
      'INSERT IGNORE INTO intranet_server_samples (sampled_at, online, players, max_players, staff_online) VALUES (?,?,?,?,?)',
      [minute, status.online ? 1 : 0, status.players, status.maxPlayers, players?.filter((p) => p.staffOnDuty).length ?? 0]);
    const prev = await ctx.kv.get('live:last_online');
    if (prev === '1' && !status.online) {
      await notifyByMinGrade(ctx, 50, { type: 'error', title: 'FiveM desconectado', body: 'El bridge dejó de enviar heartbeats.', link: '/sistema' });
    }
    await ctx.kv.set('live:last_online', status.online ? '1' : '0');
    ctx.realtime.toPermission('dashboard.view', 'server:status', status);
  });

  every(6 * 3600_000, 'mafia-expiry', async () => {
    const rows = await query<{ id: number; name: string; expiration_date: Date }>(ctx.db.fivem,
      'SELECT id, name, expiration_date FROM mrv_mafias WHERE expiration_date BETWEEN UTC_TIMESTAMP() AND DATE_ADD(UTC_TIMESTAMP(), INTERVAL 3 DAY)');
    for (const m of rows) {
      const key = `notified:mafia-expiry:${m.id}:${new Date(m.expiration_date).toISOString().slice(0, 10)}`;
      if (await ctx.kv.setNx(key, '1', 4 * 86400)) {
        await notifyByMinGrade(ctx, 80, { type: 'mafia', title: 'Mafia próxima a vencer', body: `${m.name} vence el ${new Date(m.expiration_date).toLocaleDateString('es-AR')}`, link: `/mafias/mrv_mafias/${m.id}` });
      }
    }
  });

  every(3600_000, 'retention', async () => {
    const connDays = await getNumberSetting(ctx, 'retention.connection_logs_days', 30);
    const ipDays = await getNumberSetting(ctx, 'retention.ip_days', 14);
    const fivemDays = await getNumberSetting(ctx, 'retention.fivem_sessions_days', 60);
    await execute(ctx.db.intranet, 'DELETE FROM intranet_connection_logs WHERE created_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? DAY)', [connDays]);
    await execute(ctx.db.intranet, 'UPDATE intranet_connection_logs SET ip_enc = NULL WHERE ip_enc IS NOT NULL AND created_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? DAY)', [ipDays]);
    await execute(ctx.db.intranet, 'UPDATE intranet_auth_sessions SET ip_enc = NULL WHERE ip_enc IS NOT NULL AND created_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? DAY)', [ipDays]);
    await execute(ctx.db.intranet, 'UPDATE intranet_fivem_sessions SET ip_enc = NULL WHERE ip_enc IS NOT NULL AND connected_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? DAY)', [ipDays]);
    await execute(ctx.db.intranet, 'DELETE FROM intranet_fivem_sessions WHERE connected_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? DAY)', [fivemDays]);
    await execute(ctx.db.intranet, 'DELETE FROM intranet_auth_sessions WHERE expires_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 30 DAY)');
    await execute(ctx.db.intranet, 'DELETE FROM intranet_server_samples WHERE sampled_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 180 DAY)');
    await execute(ctx.db.intranet, "UPDATE intranet_approvals SET status = 'expired' WHERE status = 'pending' AND expires_at < UTC_TIMESTAMP(3)");
  });

  every(5_000, 'discord-outbox', async () => { await flushDiscordOutbox(ctx); });

  // Operaciones cuya acción expiró sin respuesta de FiveM: se marcan como expiradas (nunca como exitosas).
  every(60_000, 'vip-reservations', () => expireVipReservations(ctx));
  every(30_000, 'reconcile-operations', async () => { await reconcileOperations(ctx); });

  return () => timers.forEach(clearInterval);
}
