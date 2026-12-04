import { sha256Hex, verifyBridgeSignature } from '@intranet/auth';
import { execute, queryList, queryOne, transaction } from '@intranet/database';
import { asJson, normalizeIdentifierList, type BridgeActionType, type NormalizedIdentifier } from '@intranet/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../lib/audit.js';
import { AppError, unauthorized } from '../lib/errors.js';
import { ipInfo } from '../lib/ip.js';
import { onActionResult } from '../lib/operations.js';
import { ingestReportCreated, ingestReportIngame } from '../lib/reports.js';
import { redeemVipCode, settleVipRedemption } from '../lib/vip-redeem.js';
import { LIVE_PLAYERS_KEY, LIVE_SERVER_KEY, getServerStatus, type LivePlayer, type LiveServer } from '../lib/live.js';

declare module 'fastify' {
  interface FastifyRequest { rawBody?: string }
}

const identifiersSchema = z.array(z.string().max(120)).max(20);
const num = z.number().finite().nullable().optional();

const playerSchema = z.object({
  serverId: z.number().int().positive().max(65535),
  name: z.string().max(100),
  identifiers: identifiersSchema,
  health: num, maxHealth: num, armor: num,
  isDead: z.boolean().nullable().optional(),
  job: z.string().max(64).nullable().optional(), jobGrade: z.number().int().nullable().optional(),
  job2: z.string().max(64).nullable().optional(), job2Grade: z.number().int().nullable().optional(),
  ping: z.number().int().nullable().optional(),
  group: z.string().max(50).nullable().optional(),
  staffOnDuty: z.boolean().optional(),
  connectedAt: z.string().max(40).nullable().optional(),
});

const eventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('player_connected'), eventId: z.string().min(8).max(64), serverId: z.number().int(), name: z.string().max(100), identifiers: identifiersSchema, ip: z.string().max(64).optional() }),
  z.object({
    type: z.literal('player_dropped'), eventId: z.string().min(8).max(64), serverId: z.number().int(), identifiers: identifiersSchema, reason: z.string().max(255).optional(),
    lastState: z.object({ health: num, maxHealth: num, armor: num, hunger: num, thirst: num, stress: num, isDead: z.boolean().nullable().optional() }).optional(),
  }),
  z.object({ type: z.literal('staff_duty'), eventId: z.string().min(8).max(64), identifiers: identifiersSchema, onDuty: z.boolean() }),
  z.object({ type: z.literal('admin_event'), eventId: z.string().min(8).max(64), action: z.string().max(60), staffIdentifiers: identifiersSchema, staffName: z.string().max(100).optional(), target: z.string().max(120).optional(), detail: z.string().max(500).optional() }),
  z.object({
    type: z.literal('report_created'), eventId: z.string().min(8).max(64), externalKey: z.string().regex(/^[0-9]{1,20}:[0-9]{1,10}$/), externalId: z.number().int().nonnegative().nullable().optional(),
    serverId: z.number().int().positive().max(65535), name: z.string().max(100), characterName: z.string().max(100).nullable().optional(), characterIdentifier: z.string().max(64).nullable().optional(),
    identifiers: identifiersSchema, category: z.string().max(60).nullable().optional(), message: z.string().max(2000),
  }),
  z.object({ type: z.enum(['report_attended', 'report_deleted']), eventId: z.string().min(8).max(64), externalKey: z.string().regex(/^[0-9]{1,20}:[0-9]{1,10}$/), staffName: z.string().max(100).nullable().optional(), staffIdentifiers: identifiersSchema }),
  z.object({ type: z.literal('link_code'), eventId: z.string().min(8).max(64), code: z.string().regex(/^[A-Z0-9]{6,10}$/), serverId: z.number().int(), identifiers: identifiersSchema }),
]);

function licenseOf(ids: NormalizedIdentifier[]): string | null {
  return ids.find((i) => i.type === 'license')?.value ?? null;
}

/**
 * Endpoints del recurso intranet_bridge. Autenticación: HMAC-SHA256 + timestamp + nonce de un solo uso.
 * El bridge INICIA todas las conexiones (FiveM no expone puertos). No existe ningún endpoint
 * para ejecutar comandos de consola ni SQL libre.
 */
const bridgeRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;
  const allowedIps = ctx.cfg.BRIDGE_ALLOWED_IPS.split(',').map((s) => s.trim()).filter(Boolean);

  app.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: 512 * 1024 }, (req, body, done) => {
    req.rawBody = body as string;
    try { done(null, body ? JSON.parse(body as string) : {}); } catch (e) { done(e as Error, undefined); }
  });

  app.addHook('preHandler', async (req) => {
    if (allowedIps.length && !allowedIps.includes(req.ip)) throw unauthorized('IP no autorizada para el bridge.', 'BRIDGE_IP');
    const h = (n: string) => { const v = req.headers[n]; return typeof v === 'string' ? v : ''; };
    if (h('x-bridge-id') !== ctx.cfg.BRIDGE_ID) throw unauthorized('Bridge desconocido.', 'BRIDGE_ID');
    const path = req.url.split('?')[0]!;
    const result = verifyBridgeSignature(ctx.cfg.BRIDGE_SECRET, {
      timestamp: h('x-bridge-timestamp'), nonce: h('x-bridge-nonce'), method: req.method, path,
      bodySha256: sha256Hex(req.rawBody ?? ''), signature: h('x-bridge-signature'),
    });
    if (!result.ok) {
      req.log.warn({ reason: result.reason }, 'Firma de bridge inválida');
      throw unauthorized('Firma inválida.', `BRIDGE_${result.reason.toUpperCase()}`);
    }
    // Protección contra repeticiones: cada nonce se acepta una sola vez.
    if (!(await ctx.kv.setNx(`bridge:nonce:${h('x-bridge-nonce')}`, '1', 180))) throw unauthorized('Nonce repetido.', 'BRIDGE_REPLAY');
  });

  const cfg = { config: { bridge: true, rateLimit: { max: 600, timeWindow: '1 minute' } } } as const;

  app.post('/heartbeat', {
    ...cfg,
    schema: { tags: ['bridge'], body: z.object({ serverName: z.string().max(120).nullable().optional(), players: z.number().int().min(0).max(4096), maxPlayers: z.number().int().min(0).max(4096), uptimeSeconds: z.number().int().min(0).nullable().optional(), resources: z.record(z.string().max(64), z.string().max(20)).optional() }) },
  }, async (req) => {
    const prev = await getServerStatus(ctx);
    const live: LiveServer = {
      serverName: req.body.serverName ?? null, players: req.body.players, maxPlayers: req.body.maxPlayers,
      uptimeSeconds: req.body.uptimeSeconds ?? null, resources: req.body.resources ?? {}, lastHeartbeatAt: new Date().toISOString(),
    };
    await ctx.kv.set(LIVE_SERVER_KEY, JSON.stringify(live), 3600);
    const status = await getServerStatus(ctx);
    if (!prev.online || prev.players !== status.players) ctx.realtime.toPermission('dashboard.view', 'server:status', status);
    return { ok: true, serverTime: new Date().toISOString() };
  });

  app.post('/players', { ...cfg, schema: { tags: ['bridge'], body: z.object({ players: z.array(playerSchema).max(2048) }) } }, async (req) => {
    const now = new Date().toISOString();
    const fresh = new Map<string, string>();
    for (const p of req.body.players) {
      const ids = normalizeIdentifierList(p.identifiers);
      const license = licenseOf(ids);
      if (!license) continue;
      const lp: LivePlayer = {
        serverId: p.serverId, identifier: license, name: p.name,
        identifiers: ids.map((i) => ({ type: i.type, value: i.value })),
        health: p.health ?? null, maxHealth: p.maxHealth ?? null, armor: p.armor ?? null, isDead: p.isDead ?? null,
        job: p.job ?? null, jobGrade: p.jobGrade ?? null, job2: p.job2 ?? null, job2Grade: p.job2Grade ?? null,
        ping: p.ping ?? null, group: p.group ?? null, staffOnDuty: p.staffOnDuty ?? false, connectedAt: p.connectedAt ?? null, updatedAt: now,
      };
      fresh.set(license, JSON.stringify(lp));
    }
    const current = await ctx.kv.hgetall(LIVE_PLAYERS_KEY);
    for (const k of Object.keys(current)) if (!fresh.has(k)) await ctx.kv.hdel(LIVE_PLAYERS_KEY, k);
    for (const [k, v] of fresh) await ctx.kv.hset(LIVE_PLAYERS_KEY, k, v);
    ctx.realtime.toPermission('players.online', 'players:update', { count: fresh.size });
    return { ok: true, accepted: fresh.size };
  });

  app.post('/events', { ...cfg, schema: { tags: ['bridge'], body: z.object({ events: z.array(eventSchema).max(200) }) } }, async (req) => {
    let processed = 0;
    for (const ev of req.body.events) {
      if (!(await ctx.kv.setNx(`bridge:event:${ev.eventId}`, '1', 86400))) continue; // idempotencia por eventId
      try {
        await handleEvent(ev);
        processed++;
      } catch (err) {
        req.log.error({ err, eventType: ev.type }, 'Error procesando evento del bridge');
      }
    }
    return { ok: true, processed };
  });

  async function findUserByIdentifiers(ids: NormalizedIdentifier[]): Promise<number | null> {
    const pairs = ids.filter((i) => ['license', 'steam64', 'discord'].includes(i.type));
    if (!pairs.length) return null;
    const rows = await queryList<{ user_id: number }>(ctx.db.intranet,
      `SELECT DISTINCT user_id FROM intranet_identity_links WHERE (type, value) IN (?)`, [pairs.map((p) => [p.type, p.value])]);
    if (rows.length === 1) return Number(rows[0]!.user_id);
    const discord = ids.find((i) => i.type === 'discord');
    if (rows.length === 0 && discord) {
      const u = await queryOne<{ id: number }>(ctx.db.intranet, 'SELECT id FROM intranet_users WHERE discord_id = ?', [discord.value]);
      return u ? Number(u.id) : null;
    }
    return null; // ambigüedad: nunca se asocia a varias cuentas
  }

  async function handleEvent(ev: z.infer<typeof eventSchema>): Promise<void> {
    switch (ev.type) {
      case 'player_connected': {
        const ids = normalizeIdentifierList(ev.identifiers);
        const license = licenseOf(ids);
        if (!license) return;
        const ip = ev.ip ? ipInfo(ctx, ev.ip.replace(/^ip:/, '')) : null;
        await execute(ctx.db.intranet,
          'INSERT INTO intranet_fivem_sessions (identifier, server_id, player_name, connected_at, ip_masked, ip_enc, country) VALUES (?,?,?,UTC_TIMESTAMP(3),?,?,?)',
          [license, ev.serverId, ev.name, ip?.masked ?? null, ip?.enc ?? null, ip?.country ?? null]);
        return;
      }
      case 'player_dropped': {
        const license = licenseOf(normalizeIdentifierList(ev.identifiers));
        if (!license) return;
        await execute(ctx.db.intranet,
          `UPDATE intranet_fivem_sessions SET disconnected_at = UTC_TIMESTAMP(3), disconnect_reason = ?
            WHERE identifier = ? AND disconnected_at IS NULL ORDER BY connected_at DESC LIMIT 1`, [ev.reason ?? null, license]);
        if (ev.lastState) {
          const s = ev.lastState;
          await execute(ctx.db.intranet,
            `INSERT INTO intranet_player_last_state (identifier, health, max_health, armor, hunger, thirst, stress, is_dead, recorded_at)
             VALUES (?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE health=VALUES(health), max_health=VALUES(max_health), armor=VALUES(armor),
             hunger=VALUES(hunger), thirst=VALUES(thirst), stress=VALUES(stress), is_dead=VALUES(is_dead), recorded_at=VALUES(recorded_at)`,
            [license, s.health ?? null, s.maxHealth ?? null, s.armor ?? null, s.hunger ?? null, s.thirst ?? null, s.stress ?? null, s.isDead === null || s.isDead === undefined ? null : s.isDead ? 1 : 0]);
        }
        await ctx.kv.hdel(LIVE_PLAYERS_KEY, license);
        return;
      }
      case 'staff_duty': {
        const userId = await findUserByIdentifiers(normalizeIdentifierList(ev.identifiers));
        if (!userId) return;
        if (ev.onDuty) {
          const open = await queryOne(ctx.db.intranet, 'SELECT id FROM intranet_duty_sessions WHERE user_id = ? AND ended_at IS NULL', [userId]);
          if (!open) await execute(ctx.db.intranet, "INSERT INTO intranet_duty_sessions (user_id, source, started_at) VALUES (?, 'bridge', UTC_TIMESTAMP(3))", [userId]);
        } else {
          await execute(ctx.db.intranet, 'UPDATE intranet_duty_sessions SET ended_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND ended_at IS NULL', [userId]);
        }
        return;
      }
      case 'admin_event': {
        const ids = normalizeIdentifierList(ev.staffIdentifiers);
        const userId = await findUserByIdentifiers(ids);
        await writeAudit(ctx, {
          actorUserId: userId, actorLabel: ev.staffName ?? licenseOf(ids) ?? 'FiveM', action: `fivem.${ev.action}`, module: 'fivem',
          entityType: 'player', entityId: ev.target ?? null, reason: ev.detail ?? null, after: { origin: 'intranet_bridge' },
        });
        return;
      }
      case 'report_created':
        await ingestReportCreated(ctx, ev);
        return;
      case 'report_attended':
      case 'report_deleted': {
        const staffUserId = await findUserByIdentifiers(normalizeIdentifierList(ev.staffIdentifiers));
        await ingestReportIngame(ctx, ev.type === 'report_attended' ? 'attended' : 'deleted', ev.externalKey, ev.staffName ?? null, staffUserId);
        return;
      }
      case 'link_code': {
        const raw = await ctx.kv.get(`link:code:${ev.code}`);
        if (!raw) return;
        await ctx.kv.del(`link:code:${ev.code}`);
        const { userId } = JSON.parse(raw) as { userId: number };
        const ids = normalizeIdentifierList(ev.identifiers).filter((i) => ['license', 'steam64', 'discord', 'fivem'].includes(i.type));
        const user = await queryOne<{ discord_id: string | null }>(ctx.db.intranet, 'SELECT discord_id FROM intranet_users WHERE id = ?', [userId]);
        const discordInGame = ids.find((i) => i.type === 'discord');
        // Si la cuenta tiene Discord verificado y FiveM reporta otro Discord, se rechaza (posible suplantación).
        if (user?.discord_id && discordInGame && discordInGame.value !== user.discord_id) {
          await writeAudit(ctx, { actorUserId: userId, action: 'identity.link_rejected', module: 'identities', entityType: 'user', entityId: userId, status: 'denied', reason: 'Discord en FiveM no coincide con el Discord verificado' });
          return;
        }
        await transaction(ctx.db.intranet, async (conn) => {
          for (const i of ids) {
            const [res] = await conn.execute(
              "INSERT IGNORE INTO intranet_identity_links (user_id, type, value, verified_method) VALUES (?,?,?,'link_code')", [userId, i.type, i.value]);
            void res;
          }
        });
        await writeAudit(ctx, { actorUserId: userId, action: 'identity.link_code', module: 'identities', entityType: 'user', entityId: userId, after: { identifiers: ids.map((i) => i.type) } });
        ctx.realtime.toUser(userId, 'notification:new', { id: 0, type: 'info', title: 'Identidad vinculada', body: 'Tu cuenta de FiveM quedó vinculada.', link: '/perfil', createdAt: new Date().toISOString() });
        return;
      }
    }
  }

  app.post('/actions/claim', { ...cfg, schema: { tags: ['bridge'], body: z.object({ limit: z.number().int().min(1).max(20).default(10) }) } }, async (req) => {
    return transaction(ctx.db.intranet, async (conn) => {
      const [rows] = await conn.query(
        "SELECT id, type, payload FROM intranet_action_queue WHERE status = 'pending' AND expires_at > UTC_TIMESTAMP(3) ORDER BY created_at LIMIT ? FOR UPDATE SKIP LOCKED",
        [req.body.limit]);
      const list = rows as { id: string; type: string; payload: unknown }[];
      if (list.length) {
        await conn.query("UPDATE intranet_action_queue SET status = 'executing', claimed_at = UTC_TIMESTAMP(3), attempts = attempts + 1 WHERE id IN (?)", [list.map((r) => r.id)]);
      }
      for (const r of list) ctx.realtime.toPermission('fivem.actions', 'action:update', { id: r.id, status: 'executing', error: null });
      return { actions: list.map((r) => ({ id: r.id, type: r.type, payload: asJson(r.payload) })) };
    });
  });

  app.post('/actions/:id/result', {
    ...cfg,
    schema: { tags: ['bridge'], params: z.object({ id: z.string().uuid() }), body: z.object({ status: z.enum(['completed', 'failed']), result: z.record(z.string(), z.unknown()).optional(), error: z.string().max(500).optional() }) },
  }, async (req) => {
    const a = await queryOne<{ id: string; requested_by: number; requested_name: string | null; type: BridgeActionType; target_identifier: string | null; status: string; payload: unknown }>(ctx.db.intranet,
      `SELECT q.id, q.requested_by, u.display_name AS requested_name, q.type, q.target_identifier, q.status, q.payload
         FROM intranet_action_queue q LEFT JOIN intranet_users u ON u.id = q.requested_by WHERE q.id = ?`, [req.params.id]);
    if (!a) throw new AppError(404, 'NOT_FOUND', 'Acción desconocida');
    if (a.status !== 'executing') return { ok: true, ignored: true };
    // Transición atómica: solo un resultado por acción (reintentos del bridge no duplican efectos).
    const upd = await execute(ctx.db.intranet, "UPDATE intranet_action_queue SET status = ?, result = ?, error = ?, finished_at = UTC_TIMESTAMP(3) WHERE id = ? AND status = 'executing'",
      [req.body.status, req.body.result ? JSON.stringify(req.body.result) : null, req.body.error ?? null, a.id]);
    if (!upd.affectedRows) return { ok: true, ignored: true };
    await writeAudit(ctx, { actorUserId: Number(a.requested_by), action: `fivem.action.${a.type}`, module: 'fivem', entityType: 'player', entityId: a.target_identifier,
      status: req.body.status === 'completed' ? 'success' : 'failure', after: { actionId: a.id, result: req.body.result ?? null, error: req.body.error ?? null } });
    await onActionResult(ctx, {
      id: a.id, type: a.type, status: req.body.status, payload: asJson<Record<string, unknown>>(a.payload) ?? {}, result: req.body.result ?? null,
      error: req.body.error ?? null, requestedBy: Number(a.requested_by), requestedByName: a.requested_name, targetIdentifier: a.target_identifier,
    });
    ctx.realtime.toUser(Number(a.requested_by), 'action:update', { id: a.id, status: req.body.status, error: req.body.error ?? null });
    return { ok: true };
  });

  // ── Canje IC de códigos VIP ────────────────────────────────────────────────────────
  app.post('/vip/redeem', {
    ...cfg,
    schema: { tags: ['bridge'], body: z.object({
      code: z.string().trim().max(40), identifier: z.string().max(64), characterName: z.string().max(100).nullable().optional(),
      serverId: z.number().int().positive().max(65535), identifiers: identifiersSchema,
    }) },
  }, async (req) => redeemVipCode(ctx, req.body));

  app.post('/vip/redemptions/:id/result', {
    ...cfg,
    schema: { tags: ['bridge'], params: z.object({ id: z.string().uuid() }), body: z.object({
      status: z.enum(['completed', 'failed', 'uncertain']), result: z.record(z.string(), z.unknown()).nullable().optional(), error: z.string().max(500).nullable().optional(),
    }) },
  }, async (req) => settleVipRedemption(ctx, req.params.id, req.body.status, req.body.result ?? null, req.body.error ?? null));

  app.post('/items', {
    ...cfg,
    schema: { tags: ['bridge'], body: z.object({ items: z.array(z.object({ name: z.string().max(100), label: z.string().max(100), weight: z.number().nullable().optional(), description: z.string().max(500).nullable().optional(), stack: z.boolean().nullable().optional(), rarity: z.string().max(20).nullable().optional(), image: z.string().max(255).nullable().optional() })).max(5000) }) },
  }, async (req) => {
    for (const chunk of chunks(req.body.items, 200)) {
      await ctx.db.intranet.query(
        `INSERT INTO intranet_item_catalog (name, label, weight, description, stack, rarity, image) VALUES ?
         ON DUPLICATE KEY UPDATE label=VALUES(label), weight=VALUES(weight), description=VALUES(description), stack=VALUES(stack), rarity=VALUES(rarity), image=VALUES(image)`,
        [chunk.map((i) => [i.name, i.label, i.weight === null || i.weight === undefined ? null : Math.round(i.weight), i.description ?? null, i.stack === null || i.stack === undefined ? null : i.stack ? 1 : 0, i.rarity ?? null, i.image ?? null])]);
    }
    return { ok: true, count: req.body.items.length };
  });

};

function chunks<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export default bridgeRoutes;
