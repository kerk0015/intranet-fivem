import { randomInt, randomUUID } from 'node:crypto';
import { execute, query, queryOne } from '@intranet/database';
import {
  IC_STAFF_LEVELS, canonicalGrade, characterIdentifierSchema, isIcStaffLevel, plateSchema, vehicleModelSchema, vehiclePropsSchema, type BridgeActionType,
} from '@intranet/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { enqueueAction } from '../lib/actions.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { audit } from '../lib/http.js';
import { getLivePlayer } from '../lib/live.js';
import { getSettings } from '../lib/settings.js';

/**
 * Acciones administrativas sobre un personaje (users.identifier). Todas:
 *  - exigen permiso específico + grado mínimo (backend), motivo y confirmación en la UI;
 *  - se ejecutan en FiveM a través del bridge (único escritor: respeta los datos en memoria de ESX/ox_inventory);
 *  - registran la operación con estado real (pendiente → completada/fallida/expirada) y auditoría.
 */
const params = z.object({ identifier: characterIdentifierSchema });
const reason = z.string().trim().min(5, 'El motivo debe tener al menos 5 caracteres').max(500);
const COINS_ACCOUNT_DEFAULT = 'vip'; // m_hud: Config.CoinsAccount = 'vip' (cuenta ESX en users.accounts)

/** BIGINT llega como string (supportBigNumbers): los saldos de coins caben en Number. */
const big = (v: unknown) => (v === null || v === undefined ? null : Number(v));

type OpKind = 'coins' | 'clear_inventory' | 'vehicle' | 'jail' | 'unjail' | 'staff_rank';

const charactersRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  async function loadCharacter(identifier: string) {
    const u = await queryOne<{ identifier: string; firstname: string | null; lastname: string | null; admin: number; temp_admin: number; jail_time: number; jail_reason: string | null; coins: string | null }>(
      ctx.db.fivem,
      'SELECT identifier, firstname, lastname, admin, temp_admin, jail_time, jail_reason, JSON_VALUE(accounts, CONCAT(\'$.\', ?)) AS coins FROM users WHERE identifier = ?',
      [await coinsAccount(), identifier]);
    if (!u) throw notFound('Personaje no encontrado.');
    const name = [u.firstname, u.lastname].filter(Boolean).join(' ') || null;
    return { ...u, name };
  }

  async function coinsAccount(): Promise<string> {
    const v = (await getSettings(ctx))['economy.coins_account'];
    return typeof v === 'string' && /^[a-z_]{2,20}$/.test(v) ? v : COINS_ACCOUNT_DEFAULT;
  }

  /** Crea el registro de la operación y encola la acción con el mismo id (sin ventana de carrera). */
  async function requestOperation(req: FastifyRequest, o: {
    kind: OpKind; type: BridgeActionType; identifier: string; characterName: string | null; payload: Record<string, unknown>; reason: string;
    amount?: number | null; plate?: string | null; model?: string | null; details?: unknown; before?: unknown;
  }) {
    const p = req.principal!;
    const actionId = randomUUID();
    const ins = await execute(ctx.db.intranet,
      `INSERT INTO intranet_character_operations (action_id, kind, identifier, character_name, amount, plate, model, details, reason, requested_by)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [actionId, o.kind, o.identifier, o.characterName, o.amount ?? null, o.plate ?? null, o.model ?? null, o.details ? JSON.stringify(o.details) : null, o.reason, p.userId]);
    try {
      await enqueueAction(ctx, p, o.type, o.payload, o.reason, o.identifier, { dedicated: true, id: actionId });
    } catch (err) {
      await execute(ctx.db.intranet, 'DELETE FROM intranet_character_operations WHERE id = ?', [ins.insertId]);
      throw err;
    }
    await audit(req, { action: `character.${o.kind}_requested`, module: 'characters', entityType: 'character', entityId: o.identifier, reason: o.reason, before: o.before ?? null, after: { actionId, ...o.payload } });
    return { actionId, operationId: Number(ins.insertId), status: 'pending' as const };
  }

  // ── Resumen administrativo ────────────────────────────────────────────────────────
  app.get('/:identifier/admin', { config: { permission: 'players.view' }, schema: { tags: ['characters'], summary: 'Estado administrativo del personaje', params } }, async (req) => {
    const p = req.principal!;
    const c = await loadCharacter(req.params.identifier);
    const live = await getLivePlayer(ctx, c.identifier);
    const ops = await query(ctx.db.intranet,
      `SELECT o.id, o.action_id, o.kind, o.status, o.amount, o.balance_before, o.balance_after, o.plate, o.model, o.reason, o.error, o.created_at, o.finished_at,
              u.display_name AS requested_by
         FROM intranet_character_operations o LEFT JOIN intranet_users u ON u.id = o.requested_by
        WHERE o.identifier = ? ORDER BY o.created_at DESC LIMIT 200`, [c.identifier]);
    const jail = await query(ctx.db.intranet,
      `SELECT j.id, j.minutes, j.reason, j.status, j.jailed_at, j.release_at, j.released_at, j.release_reason, j.error,
              a.display_name AS jailed_by, b.display_name AS released_by, j.release_action_id IS NOT NULL AS release_pending
         FROM intranet_jail_records j LEFT JOIN intranet_users a ON a.id = j.jailed_by LEFT JOIN intranet_users b ON b.id = j.released_by
        WHERE j.identifier = ? ORDER BY j.jailed_at DESC LIMIT 100`, [c.identifier]);
    const has = (k: string) => p.permissions.includes(k as never);
    return {
      identifier: c.identifier, name: c.name, online: Boolean(live), serverId: live?.serverId ?? null,
      coins: { account: await coinsAccount(), balance: c.coins === null ? null : Number(c.coins), source: 'users.accounts (persistido)' },
      staffLevel: { admin: Number(c.admin), tempAdmin: Number(c.temp_admin), label: IC_STAFF_LEVELS[Math.max(Number(c.admin), Number(c.temp_admin))] ?? `Nivel ${Math.max(Number(c.admin), Number(c.temp_admin))}` },
      jailColumns: { jailTime: Number(c.jail_time), jailReason: c.jail_reason, note: 'users.jail_time / jail_reason (gestionados por el recurso de prisión; unidad no verificada)' },
      jailRecords: jail, operations: ops.map((o) => ({ ...o, amount: big(o['amount']), balance_before: big(o['balance_before']), balance_after: big(o['balance_after']) })),
      can: {
        coins: has('characters.give_coins'), clearInventory: has('characters.clear_inventory'), vehicle: has('characters.give_vehicle'),
        jail: has('characters.jail'), staffRank: has('staff.ic_ranks'),
      },
      staffAuthority: await icAuthority(p.grade),
    };
  });

  // ── Coins ─────────────────────────────────────────────────────────────────────────
  app.post('/:identifier/coins', {
    config: { permission: 'characters.give_coins', rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { tags: ['characters'], summary: 'Entregar coins (cuenta ESX configurada)', params, body: z.object({ amount: z.number().int().min(1), reason }) },
  }, async (req) => {
    const max = Number((await getSettings(ctx))['economy.coins_max_per_operation'] ?? 100000);
    if (req.body.amount > max) throw badRequest(`La cantidad máxima por operación es ${max}.`, 'AMOUNT_TOO_HIGH');
    const c = await loadCharacter(req.params.identifier);
    const account = await coinsAccount();
    return requestOperation(req, {
      kind: 'coins', type: 'give_coins', identifier: c.identifier, characterName: c.name, reason: req.body.reason, amount: req.body.amount,
      payload: { identifier: c.identifier, amount: req.body.amount, account, reason: req.body.reason, staffName: req.principal!.displayName },
      before: { account, balance: c.coins === null ? null : Number(c.coins) },
    });
  });

  // ── Limpiar inventario ────────────────────────────────────────────────────────────
  app.post('/:identifier/clear-inventory', {
    config: { permission: 'characters.clear_inventory', rateLimit: { max: 5, timeWindow: '1 minute' } },
    schema: { tags: ['characters'], params, body: z.object({ includeStashes: z.boolean().default(false), reason, confirmIdentifier: z.string() }) },
  }, async (req) => {
    if (req.body.confirmIdentifier !== req.params.identifier.slice(0, 8)) throw badRequest('La confirmación no coincide con el identificador del personaje.', 'CONFIRMATION_MISMATCH');
    const c = await loadCharacter(req.params.identifier);
    const inv = await queryOne<{ n: number | null }>(ctx.db.fivem, 'SELECT JSON_LENGTH(inventory) AS n FROM users WHERE identifier = ?', [c.identifier]);
    return requestOperation(req, {
      kind: 'clear_inventory', type: 'clear_inventory', identifier: c.identifier, characterName: c.name, reason: req.body.reason,
      payload: { identifier: c.identifier, includeStashes: req.body.includeStashes, reason: req.body.reason, staffName: req.principal!.displayName },
      details: { includeStashes: req.body.includeStashes }, before: { persistedSlots: inv?.n ?? null },
    });
  });

  // ── Vehículos ─────────────────────────────────────────────────────────────────────
  async function plateTaken(plate: string): Promise<boolean> {
    const row = await queryOne(ctx.db.fivem, "SELECT 1 AS x FROM owned_vehicles WHERE plate = ? OR REPLACE(UPPER(plate), ' ', '') = REPLACE(?, ' ', '') LIMIT 1", [plate, plate]);
    return Boolean(row);
  }

  app.get('/plates/:plate', { config: { permission: 'characters.give_vehicle' }, schema: { tags: ['characters'], params: z.object({ plate: plateSchema }) } }, async (req) => ({
    plate: req.params.plate, available: !(await plateTaken(req.params.plate)),
  }));

  app.get('/vehicle-models', { config: { permission: 'characters.give_vehicle' }, schema: { tags: ['characters'], querystring: z.object({ q: z.string().max(40).default('') }) } }, async (req) =>
    query(ctx.db.fivem, 'SELECT model, name, category, price FROM vehicles WHERE model LIKE ? OR name LIKE ? ORDER BY name LIMIT 30', [`%${req.query.q}%`, `%${req.query.q}%`]));

  app.post('/:identifier/vehicles', {
    config: { permission: 'characters.give_vehicle', rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: {
      tags: ['characters'], params,
      body: z.object({
        model: vehicleModelSchema, plate: plateSchema.optional().or(z.literal('').transform(() => undefined)), type: z.enum(['car', 'boat', 'heli', 'plane']).default('car'),
        props: vehiclePropsSchema.default({}), allowUnknownModel: z.boolean().default(false), reason,
      }),
    },
  }, async (req) => {
    const c = await loadCharacter(req.params.identifier);
    const known = await queryOne(ctx.db.fivem, 'SELECT model FROM vehicles WHERE model = ?', [req.body.model]);
    if (!known && !req.body.allowUnknownModel) {
      throw badRequest('El modelo no figura en la tabla `vehicles`. Si es un vehículo addon válido, confirma "modelo no listado".', 'UNKNOWN_MODEL');
    }
    let plate = req.body.plate;
    if (plate) {
      if (await plateTaken(plate)) throw conflict('La matrícula ya está registrada en owned_vehicles.', 'PLATE_TAKEN');
    } else {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      for (let i = 0; i < 25 && !plate; i++) {
        const candidate = Array.from({ length: 8 }, () => chars[randomInt(chars.length)]).join('');
        if (!(await plateTaken(candidate))) plate = candidate;
      }
      if (!plate) throw conflict('No se pudo generar una matrícula libre. Indica una manualmente.', 'PLATE_GENERATION_FAILED');
    }
    return {
      plate,
      ...(await requestOperation(req, {
        kind: 'vehicle', type: 'give_vehicle', identifier: c.identifier, characterName: c.name, reason: req.body.reason, plate, model: req.body.model,
        payload: { identifier: c.identifier, model: req.body.model, plate, type: req.body.type, props: req.body.props, staffName: req.principal!.displayName },
        details: { type: req.body.type, props: req.body.props, knownModel: Boolean(known) },
      })),
    };
  });

  // ── Prisión ───────────────────────────────────────────────────────────────────────
  app.post('/:identifier/jail', {
    config: { permission: 'characters.jail', rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { tags: ['characters'], params, body: z.object({ minutes: z.number().int().min(1).max(10_080), reason }) },
  }, async (req) => {
    const c = await loadCharacter(req.params.identifier);
    const active = await queryOne(ctx.db.intranet, "SELECT id FROM intranet_jail_records WHERE identifier = ? AND status IN ('pending','active')", [c.identifier]);
    if (active) throw conflict('El personaje ya tiene una condena activa o pendiente registrada desde la intranet.', 'ALREADY_JAILED');
    const rec = await execute(ctx.db.intranet, 'INSERT INTO intranet_jail_records (identifier, character_name, minutes, reason, jailed_by) VALUES (?,?,?,?,?)',
      [c.identifier, c.name, req.body.minutes, req.body.reason, req.principal!.userId]);
    const recordId = Number(rec.insertId);
    try {
      const r = await requestOperation(req, {
        kind: 'jail', type: 'jail', identifier: c.identifier, characterName: c.name, reason: req.body.reason, amount: req.body.minutes,
        payload: { identifier: c.identifier, minutes: req.body.minutes, reason: req.body.reason, recordId, staffName: req.principal!.displayName },
        before: { jailTime: Number(c.jail_time), jailReason: c.jail_reason },
      });
      await execute(ctx.db.intranet, 'UPDATE intranet_jail_records SET jail_action_id = ? WHERE id = ?', [r.actionId, recordId]);
      return { ...r, recordId };
    } catch (err) {
      await execute(ctx.db.intranet, "DELETE FROM intranet_jail_records WHERE id = ? AND status = 'pending'", [recordId]);
      throw err;
    }
  });

  app.post('/:identifier/jail/:recordId/release', {
    config: { permission: 'characters.jail', rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { tags: ['characters'], params: params.extend({ recordId: z.coerce.number().int().positive() }), body: z.object({ reason }) },
  }, async (req) => {
    const c = await loadCharacter(req.params.identifier);
    const actionId = randomUUID();
    // Reserva atómica de la liberación (evita dobles solicitudes simultáneas).
    const upd = await execute(ctx.db.intranet,
      "UPDATE intranet_jail_records SET release_action_id = ?, released_by = ?, release_reason = ? WHERE id = ? AND identifier = ? AND status = 'active' AND release_action_id IS NULL",
      [actionId, req.principal!.userId, req.body.reason, req.params.recordId, c.identifier]);
    if (!upd.affectedRows) throw conflict('La condena no está activa o ya hay una liberación en curso.', 'NOT_RELEASABLE');
    const ins = await execute(ctx.db.intranet,
      'INSERT INTO intranet_character_operations (action_id, kind, identifier, character_name, reason, requested_by, details) VALUES (?,?,?,?,?,?,?)',
      [actionId, 'unjail', c.identifier, c.name, req.body.reason, req.principal!.userId, JSON.stringify({ recordId: req.params.recordId })]);
    try {
      await enqueueAction(ctx, req.principal!, 'unjail',
        { identifier: c.identifier, reason: req.body.reason, recordId: req.params.recordId, staffName: req.principal!.displayName }, req.body.reason, c.identifier, { dedicated: true, id: actionId });
    } catch (err) {
      await execute(ctx.db.intranet, 'UPDATE intranet_jail_records SET release_action_id = NULL, released_by = NULL, release_reason = NULL WHERE id = ? AND release_action_id = ?', [req.params.recordId, actionId]);
      await execute(ctx.db.intranet, 'DELETE FROM intranet_character_operations WHERE id = ?', [ins.insertId]);
      throw err;
    }
    await audit(req, { action: 'character.unjail_requested', module: 'characters', entityType: 'character', entityId: c.identifier, reason: req.body.reason, after: { actionId, recordId: req.params.recordId } });
    return { actionId, status: 'pending' as const };
  });

  // ── Rango administrativo IC (users.admin / bm_lib) ────────────────────────────────
  async function icAuthority(grade: number): Promise<number> {
    const map = (await getSettings(ctx))['staff.ic_authority_by_grade'];
    const m = map && typeof map === 'object' ? (map as Record<string, unknown>) : {};
    const v = m[String(canonicalGrade(grade))];
    return typeof v === 'number' && Number.isInteger(v) ? v : 0;
  }

  app.post('/:identifier/staff-rank', {
    config: { permission: 'staff.ic_ranks', rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { tags: ['characters'], summary: 'Asignar o retirar rango administrativo IC', params, body: z.object({ level: z.number().int().min(0).max(99), reason }) },
  }, async (req) => {
    const p = req.principal!;
    if (!isIcStaffLevel(req.body.level)) throw badRequest('El nivel no existe en bm_lib (0–6, 98, 99).', 'INVALID_LEVEL');
    const c = await loadCharacter(req.params.identifier);
    const current = Math.max(Number(c.admin), Number(c.temp_admin));
    const authority = await icAuthority(p.grade);
    // Anti-escalamiento: no asignar un nivel igual o superior a la propia autoridad, ni modificar a alguien de nivel igual o superior.
    if (req.body.level >= authority) throw forbidden(`Tu grado solo permite asignar niveles inferiores a ${IC_STAFF_LEVELS[authority] ?? authority}.`, 'IC_RANK_ESCALATION');
    if (current >= authority) throw forbidden('No puedes modificar a una persona con un nivel igual o superior a tu autoridad.', 'IC_RANK_HIERARCHY');
    const own = await queryOne(ctx.db.intranet, "SELECT 1 AS x FROM intranet_identity_links WHERE user_id = ? AND type = 'license' AND value = ?", [p.userId, c.identifier]);
    if (own) throw forbidden('No puedes modificar tu propio rango.', 'SELF_MODIFICATION');
    if (current === req.body.level) throw conflict('La persona ya tiene ese nivel.', 'NO_CHANGE');
    return requestOperation(req, {
      kind: 'staff_rank', type: 'set_staff_rank', identifier: c.identifier, characterName: c.name, reason: req.body.reason, amount: req.body.level,
      payload: { identifier: c.identifier, level: req.body.level, staffName: p.displayName },
      before: { admin: Number(c.admin), tempAdmin: Number(c.temp_admin) }, details: { from: current, to: req.body.level },
    });
  });

  /** Integrantes con rango IC (users.admin o temp_admin > 0) e historial de cambios hechos desde la intranet. */
  app.get('/staff-ranks/list', { config: { permission: 'staff.view' }, schema: { tags: ['characters'] } }, async (req) => {
    const rows = await query<{ identifier: string; firstname: string | null; lastname: string | null; admin: number; temp_admin: number; online: number; last_disconnect: Date | null }>(ctx.db.fivem,
      'SELECT identifier, firstname, lastname, admin, temp_admin, online, last_disconnect FROM users WHERE admin > 0 OR temp_admin > 0 ORDER BY GREATEST(admin, temp_admin) DESC, firstname');
    const history = await query(ctx.db.intranet,
      `SELECT o.id, o.identifier, o.character_name, o.status, o.amount AS level, JSON_VALUE(o.details, '$.from') AS from_level, o.reason, o.error, o.created_at, o.finished_at, u.display_name AS requested_by
         FROM intranet_character_operations o LEFT JOIN intranet_users u ON u.id = o.requested_by WHERE o.kind = 'staff_rank' ORDER BY o.created_at DESC LIMIT 200`);
    return {
      levels: IC_STAFF_LEVELS,
      authority: await icAuthority(req.principal!.grade),
      members: rows.map((r) => {
        const level = Math.max(Number(r.admin), Number(r.temp_admin));
        return {
          identifier: r.identifier, name: [r.firstname, r.lastname].filter(Boolean).join(' ') || null, admin: Number(r.admin), tempAdmin: Number(r.temp_admin),
          level, label: IC_STAFF_LEVELS[level] ?? `Nivel ${level}`, permissionsActive: Number(r.admin) > 0,
          online: Number(r.online) === 1, lastDisconnect: r.last_disconnect,
        };
      }),
      history,
    };
  });

  /** Historial global de operaciones sobre personajes (coins, vehículos, inventarios, prisión). */
  app.get('/operations/list', {
    config: { permission: 'players.view_history' },
    schema: { tags: ['characters'], querystring: z.object({ kind: z.enum(['coins', 'clear_inventory', 'vehicle', 'jail', 'unjail', 'staff_rank']).optional(), status: z.enum(['pending', 'completed', 'failed', 'expired']).optional(), page: z.coerce.number().int().min(1).default(1) }) },
  }, async (req) => {
    const where: string[] = []; const args: string[] = [];
    if (req.query.kind) { where.push('o.kind = ?'); args.push(req.query.kind); }
    if (req.query.status) { where.push('o.status = ?'); args.push(req.query.status); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = Number((await queryOne<{ c: number }>(ctx.db.intranet, `SELECT COUNT(*) AS c FROM intranet_character_operations o ${w}`, args))?.c ?? 0);
    const items = await query(ctx.db.intranet,
      `SELECT o.id, o.kind, o.identifier, o.character_name, o.status, o.amount, o.balance_before, o.balance_after, o.plate, o.model, o.reason, o.error, o.created_at, o.finished_at, u.display_name AS requested_by
         FROM intranet_character_operations o LEFT JOIN intranet_users u ON u.id = o.requested_by ${w} ORDER BY o.created_at DESC LIMIT 50 OFFSET ?`, [...args, (req.query.page - 1) * 50]);
    return { total, page: req.query.page, pageSize: 50, items };
  });
};

export default charactersRoutes;
