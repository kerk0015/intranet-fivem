import { sha256Hex } from '@intranet/auth';
import { execute, query } from '@intranet/database';
import { discordWebhookFor, type DiscordChannel } from '../config.js';
import type { AppContext } from './context.js';

/**
 * Notificaciones a Discord mediante webhooks configurados en el servidor (DISCORD_WEBHOOK_*).
 *  - Cola persistente `intranet_discord_outbox` con clave de deduplicación: un evento nunca se publica dos veces.
 *  - Reintentos con espera exponencial y respeto de `retry_after` (429).
 *  - Sin menciones (@everyone/@here/roles) y sin IP completas en el contenido.
 *  - Las URL de webhook nunca salen del backend.
 */
export interface DiscordEmbed {
  title: string;
  description?: string;
  color?: number;
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: string;
}

export const DISCORD_COLORS = { info: 0x3b82f6, success: 0x22c55e, warning: 0xf59e0b, danger: 0xef4444, neutral: 0x64748b } as const;

const IPV4 = /\b(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}\b/g;
const clean = (v: string, max: number) => {
  const s = v.replace(IPV4, '$1.$2.x.x').replace(/@(everyone|here)/gi, '@​$1').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/** Encola una notificación. Si el canal no está configurado, queda registrada como `skipped`. */
export async function queueDiscord(ctx: AppContext, channel: DiscordChannel, dedupeKey: string, embed: DiscordEmbed): Promise<void> {
  const url = discordWebhookFor(ctx.cfg, channel);
  const payload = {
    username: 'Maleanteo RP · Intranet',
    allowed_mentions: { parse: [] },
    embeds: [{
      title: clean(embed.title, 250),
      description: embed.description ? clean(embed.description, 3500) : undefined,
      color: embed.color ?? DISCORD_COLORS.info,
      fields: (embed.fields ?? []).slice(0, 20).map((f) => ({ name: clean(f.name, 250), value: clean(f.value || '—', 1000), inline: f.inline ?? false })),
      footer: { text: clean(embed.footer ?? 'Maleanteo RP - Intranet', 200) },
      timestamp: new Date().toISOString(),
    }],
  };
  await execute(ctx.db.intranet,
    'INSERT IGNORE INTO intranet_discord_outbox (channel, dedupe_key, payload, status) VALUES (?,?,?,?)',
    [channel, sha256Hex(`${channel}|${dedupeKey}`), JSON.stringify(payload), url ? 'pending' : 'skipped']);
}

/** Procesa la cola (llamado por la tarea periódica). Devuelve cuántos mensajes se enviaron. */
export async function flushDiscordOutbox(ctx: AppContext, limit = 10): Promise<number> {
  const rows = await query<{ id: number; channel: DiscordChannel; payload: unknown; attempts: number }>(ctx.db.intranet,
    "SELECT id, channel, payload, attempts FROM intranet_discord_outbox WHERE status = 'pending' AND next_attempt_at <= UTC_TIMESTAMP(3) ORDER BY id LIMIT ?", [limit]);
  let sent = 0;
  for (const row of rows) {
    const url = discordWebhookFor(ctx.cfg, row.channel);
    if (!url) {
      await execute(ctx.db.intranet, "UPDATE intranet_discord_outbox SET status = 'skipped', last_error = 'Canal sin webhook configurado' WHERE id = ?", [row.id]);
      continue;
    }
    const body = typeof row.payload === 'string' ? row.payload : JSON.stringify(row.payload);
    let error: string | null = null; let retryAfterMs: number | null = null;
    try {
      const res = await fetch(`${url}?wait=true`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(8000) });
      if (res.status === 429) {
        const j = (await res.json().catch(() => ({}))) as { retry_after?: number };
        retryAfterMs = Math.ceil((j.retry_after ?? 2) * 1000);
        error = 'Límite de Discord (429)';
      } else if (!res.ok) {
        error = `Discord respondió ${res.status}`;
        if (res.status === 401 || res.status === 403 || res.status === 404) retryAfterMs = -1; // webhook inválido: no reintentar
      }
    } catch (err) {
      error = `Error de red: ${(err as Error).name}`;
    }
    if (!error) {
      await execute(ctx.db.intranet, "UPDATE intranet_discord_outbox SET status = 'sent', sent_at = UTC_TIMESTAMP(3), attempts = attempts + 1, last_error = NULL WHERE id = ?", [row.id]);
      sent++;
      continue;
    }
    const attempts = row.attempts + 1;
    const giveUp = retryAfterMs === -1 || attempts >= 6;
    const delayMs = retryAfterMs && retryAfterMs > 0 ? retryAfterMs : Math.min(15 * 60_000, 5000 * 2 ** attempts);
    await execute(ctx.db.intranet,
      'UPDATE intranet_discord_outbox SET status = ?, attempts = ?, last_error = ?, next_attempt_at = DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? MICROSECOND) WHERE id = ?',
      [giveUp ? 'failed' : 'pending', attempts, error, delayMs * 1000, row.id]);
    if (retryAfterMs && retryAfterMs > 0) break; // respetar el límite global
  }
  return sent;
}
