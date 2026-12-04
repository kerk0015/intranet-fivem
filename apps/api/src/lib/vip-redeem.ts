import { randomUUID } from 'node:crypto';
import { queryOne, transaction } from '@intranet/database';
import { asJson, normalizeIdentifierList, type VipReward } from '@intranet/shared';
import { writeAudit } from './audit.js';
import type { AppContext } from './context.js';
import { DISCORD_COLORS, queueDiscord } from './discord.js';
import { AppError } from './errors.js';
import { getSettings } from './settings.js';
import { hashVipCode, normalizeVipCode } from './vip.js';

export const NO_CONFIRMATION = 'Sin confirmación de FiveM';

/** Mensajes para el jugador (se muestran en el chat del juego). Nunca revelan si un código existe para otro. */
const fail = (status: number, code: string, message: string) => new AppError(status, code, message);

export async function coinsAccountName(ctx: AppContext): Promise<string> {
  const v = (await getSettings(ctx))['economy.coins_account'];
  return typeof v === 'string' && /^[a-z_]{2,20}$/.test(v) ? v : 'vip';
}

function rewardSummary(r: VipReward): string {
  const parts: string[] = [];
  if (r.coins) parts.push(`${r.coins} coins`);
  if (r.money) parts.push(`$${r.money} efectivo`);
  if (r.bank) parts.push(`$${r.bank} banco`);
  for (const i of r.items ?? []) parts.push(`${i.count}x ${i.name}`);
  if (r.vehicle) parts.push(`vehículo ${r.vehicle.model}`);
  return parts.join(', ') || '—';
}

interface RedeemInput { code: string; identifier: string; characterName?: string | null; serverId: number; identifiers: string[] }

/**
 * Valida y RESERVA un uso del código dentro de una transacción con bloqueo de fila (SELECT … FOR UPDATE):
 * dos canjes simultáneos del mismo código se serializan, así que nunca se supera max_uses ni el límite por jugador.
 * La reserva pasa a completed/failed cuando FiveM confirma la entrega (settleVipRedemption).
 */
export async function redeemVipCode(ctx: AppContext, input: RedeemInput) {
  const identifier = input.identifier.replace(/^char\d+:/i, '').toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(identifier)) throw fail(400, 'VIP_BAD_IDENTIFIER', 'Tu personaje no tiene un identificador válido.');
  const license = normalizeIdentifierList(input.identifiers).find((i) => i.type === 'license')?.value ?? identifier;

  // Anti fuerza bruta: 8 intentos fallidos por licencia cada 15 minutos.
  const failKey = `vip:fail:${license}`;
  const fails = Number((await ctx.kv.get(failKey)) ?? 0);
  if (fails >= 8) throw fail(429, 'VIP_RATE_LIMIT', 'Demasiados intentos fallidos. Espera 15 minutos.');

  const normalized = normalizeVipCode(input.code);
  if (normalized.length < 8) {
    await ctx.kv.incr(failKey, 900);
    throw fail(400, 'VIP_INVALID', 'Código inválido.');
  }
  const codeHash = hashVipCode(ctx, normalized);
  const coinsAccount = await coinsAccountName(ctx);

  const outcome = await transaction(ctx.db.intranet, async (conn) => {
    const [rows] = await conn.query(
      `SELECT id, category, reward, max_uses, uses, per_player_limit, status,
              (starts_at IS NOT NULL AND starts_at > UTC_TIMESTAMP(3)) AS not_started,
              (expires_at IS NOT NULL AND expires_at <= UTC_TIMESTAMP(3)) AS expired
         FROM intranet_vip_codes WHERE code_hash = ? FOR UPDATE`, [codeHash]);
    const c = (rows as { id: number; category: string; reward: unknown; max_uses: number; uses: number; per_player_limit: number; status: string; not_started: number; expired: number }[])[0];
    if (!c) return { error: fail(404, 'VIP_INVALID', 'Código inválido.'), countFail: true };
    if (c.status !== 'active') return { error: fail(409, 'VIP_INACTIVE', 'Este código no está activo.') };
    if (Number(c.not_started)) return { error: fail(409, 'VIP_NOT_STARTED', 'Este código todavía no está disponible.') };
    if (Number(c.expired)) return { error: fail(409, 'VIP_EXPIRED', 'Este código expiró.') };
    if (Number(c.uses) >= Number(c.max_uses)) return { error: fail(409, 'VIP_EXHAUSTED', 'Este código ya alcanzó el máximo de usos.') };
    const [mine] = await conn.query(
      "SELECT COUNT(*) AS n FROM intranet_vip_redemptions WHERE code_id = ? AND identifier = ? AND status IN ('reserved','completed','uncertain')", [c.id, identifier]);
    if (Number((mine as { n: number }[])[0]?.n ?? 0) >= Number(c.per_player_limit)) return { error: fail(409, 'VIP_ALREADY_REDEEMED', 'Ya canjeaste este código.') };
    const [pending] = await conn.query("SELECT COUNT(*) AS n FROM intranet_vip_redemptions WHERE identifier = ? AND status = 'reserved'", [identifier]);
    if (Number((pending as { n: number }[])[0]?.n ?? 0) > 0) return { error: fail(409, 'VIP_BUSY', 'Tienes otro canje en curso. Espera a que termine.') };

    const reward = asJson<VipReward>(c.reward)!;
    const id = randomUUID();
    await conn.query('UPDATE intranet_vip_codes SET uses = uses + 1 WHERE id = ?', [c.id]);
    await conn.query(
      'INSERT INTO intranet_vip_redemptions (id, code_id, identifier, character_name, server_id, status, reward) VALUES (?,?,?,?,?,?,?)',
      [id, c.id, identifier, input.characterName ?? null, input.serverId, 'reserved', JSON.stringify(reward)]);
    return { id, codeId: Number(c.id), category: c.category, reward };
  });

  if ('error' in outcome) {
    if (outcome.countFail) await ctx.kv.incr(failKey, 900);
    await writeAudit(ctx, { actorUserId: null, actorLabel: input.characterName ?? license, action: 'vip.redeem_rejected', module: 'vip', entityType: 'character', entityId: identifier, status: 'denied', reason: outcome.error!.code });
    throw outcome.error;
  }
  await writeAudit(ctx, { actorUserId: null, actorLabel: input.characterName ?? license, action: 'vip.redeem_reserved', module: 'vip', entityType: 'vip_code', entityId: String(outcome.codeId), after: { redemptionId: outcome.id, identifier } });
  return { ok: true, redemptionId: outcome.id, reward: { ...outcome.reward, coinsAccount, label: outcome.reward.label ?? rewardSummary(outcome.reward) } };
}

/** Confirmación de FiveM. failed devuelve el uso reservado; uncertain lo conserva y queda para revisión manual. */
export async function settleVipRedemption(ctx: AppContext, id: string, status: 'completed' | 'failed' | 'uncertain', result: Record<string, unknown> | null, error: string | null) {
  const r = await transaction(ctx.db.intranet, async (conn) => {
    const [rows] = await conn.query('SELECT id, code_id, identifier, character_name, status, reward, error FROM intranet_vip_redemptions WHERE id = ? FOR UPDATE', [id]);
    const red = (rows as { id: string; code_id: number; identifier: string; character_name: string | null; status: string; reward: unknown; error: string | null }[])[0];
    if (!red) throw new AppError(404, 'NOT_FOUND', 'Canje desconocido');
    // Se acepta también si la intranet lo había marcado como "sin confirmación" por tiempo (el bridge confirma tarde).
    const late = red.status === 'uncertain' && red.error?.startsWith(NO_CONFIRMATION);
    if (red.status !== 'reserved' && !late) throw new AppError(409, 'ALREADY_SETTLED', 'El canje ya tenía resultado');
    await conn.query('UPDATE intranet_vip_redemptions SET status = ?, result = ?, error = ?, finished_at = UTC_TIMESTAMP(3) WHERE id = ?',
      [status, result ? JSON.stringify(result) : null, error, id]);
    if (status === 'failed') await conn.query('UPDATE intranet_vip_codes SET uses = uses - 1 WHERE id = ? AND uses > 0', [red.code_id]);
    return red;
  });
  await writeAudit(ctx, {
    actorUserId: null, actorLabel: r.character_name ?? r.identifier, action: `vip.redeem_${status}`, module: 'vip', entityType: 'vip_code', entityId: String(r.code_id),
    status: status === 'completed' ? 'success' : 'failure', after: { redemptionId: id, identifier: r.identifier, result, error },
  });
  const code = await queryOne<{ code_hint: string; category: string }>(ctx.db.intranet, 'SELECT code_hint, category FROM intranet_vip_codes WHERE id = ?', [r.code_id]);
  const reward = asJson<VipReward>(r.reward);
  await queueDiscord(ctx, 'vip', `vip:${id}:${status}`, {
    title: status === 'completed' ? 'Código VIP canjeado' : status === 'failed' ? 'Canje VIP fallido (uso devuelto)' : 'Canje VIP interrumpido: revisar',
    color: status === 'completed' ? DISCORD_COLORS.success : status === 'failed' ? DISCORD_COLORS.danger : DISCORD_COLORS.warning,
    fields: [
      { name: 'Personaje', value: r.character_name ?? '—', inline: true },
      { name: 'Código', value: `…${code?.code_hint ?? '????'} (${code?.category ?? '—'})`, inline: true },
      { name: 'Recompensa', value: reward ? rewardSummary(reward) : '—' },
      ...(error ? [{ name: 'Detalle', value: error }] : []),
    ],
  });
  ctx.realtime.toPermission('vip_codes.view', 'operation:update', { kind: 'vip_redemption', identifier: r.identifier, status });
  return { ok: true };
}

/** Reservas sin confirmar tras 30 minutos → `uncertain` (revisión manual; el uso no se devuelve automáticamente). */
export async function expireVipReservations(ctx: AppContext): Promise<void> {
  await ctx.db.intranet.query(
    `UPDATE intranet_vip_redemptions SET status = 'uncertain', error = ?, finished_at = UTC_TIMESTAMP(3)
      WHERE status = 'reserved' AND created_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 30 MINUTE)`,
    [`${NO_CONFIRMATION}: verificar si el personaje recibió la recompensa y resolver el canje`]);
}
