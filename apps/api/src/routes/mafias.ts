import { randomUUID } from 'node:crypto';
import { execute, query, queryList, queryOne } from '@intranet/database';
import {
  MAFIA_LEVELS, asJson, characterIdentifierSchema, mafiaNameSchema, mafiaPointsSchema, parseOxInventory, reasonSchema, safeJsonParse, vehicleModelSchema,
  type BridgeActionType,
} from '@intranet/shared';
import type { FastifyRequest } from 'fastify';
import { enqueueAction } from '../lib/actions.js';
import { badRequest, conflict } from '../lib/errors.js';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { notFound } from '../lib/errors.js';
import { audit } from '../lib/http.js';
import { loadItemCatalog } from '../lib/items.js';
import { getLivePlayers } from '../lib/live.js';
import { detectMafiaSystems, loadMafias } from '../lib/org.js';

const params = z.object({ source: z.enum(['mrv_mafias', 'bm_mafias', 'arg_mafias']), id: z.coerce.number().int().positive() });

const mafiasRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  app.get('/', { config: { permission: 'mafias.view' }, schema: { tags: ['mafias'] } }, async () => {
    const [mafias, systems, live] = await Promise.all([loadMafias(ctx), detectMafiaSystems(ctx), getLivePlayers(ctx)]);
    const online = new Set((live ?? []).map((p) => p.identifier));
    return {
      systems, liveAvailable: Boolean(live),
      items: mafias.map((m) => ({
        source: m.source, id: m.id, name: m.name, displayName: m.displayName, level: m.level, expirationDate: m.expirationDate, expired: m.expired,
        members: m.members.length, bosses: m.bosses.map((b) => ({ identifier: b.identifier, name: b.name })), inconsistencies: m.inconsistencies.length,
        online: live ? m.members.filter((x) => x.identifier && online.has(x.identifier)).length : null, discordRole: m.discordRole, strike: m.strike,
      })),
    };
  });

  app.get('/bosses', { config: { permission: 'mafias.view' }, schema: { tags: ['mafias'], summary: 'Jefes de mafias (rank = 1)' } }, async () => {
    const [mafias, live] = await Promise.all([loadMafias(ctx), getLivePlayers(ctx)]);
    const online = new Set((live ?? []).map((p) => p.identifier));
    const ids = mafias.flatMap((m) => m.bosses.map((b) => b.identifier)).filter((x): x is string => Boolean(x));
    const chars = ids.length ? await queryList<{ identifier: string; firstname: string | null; lastname: string | null }>(ctx.db.fivem,
      'SELECT identifier, firstname, lastname FROM users WHERE identifier IN (?)', [ids]) : [];
    const names = new Map(chars.map((c) => [c.identifier, [c.firstname, c.lastname].filter(Boolean).join(' ')]));
    return {
      liveAvailable: Boolean(live),
      items: mafias.map((m) => ({
        source: m.source, id: m.id, name: m.displayName, level: m.level, expirationDate: m.expirationDate,
        status: m.bosses.length ? 'ok' : 'Sin jefe registrado',
        bosses: m.bosses.map((b) => ({ identifier: b.identifier, memberName: b.name, characterName: b.identifier ? names.get(b.identifier) ?? null : null, online: live && b.identifier ? online.has(b.identifier) : null, rank: b.rank })),
        jefeId: m.jefeId,
        inconsistencies: m.inconsistencies.filter((i) => i.code === 'JEFE_ID_MISMATCH' || i.code === 'UNKNOWN_RANK'),
      })),
    };
  });

  app.get('/:source/:id', { config: { permission: 'mafias.view' }, schema: { tags: ['mafias'], params } }, async (req) => {
    const m = (await loadMafias(ctx)).find((x) => x.source === req.params.source && x.id === req.params.id);
    if (!m) throw notFound('Mafia no encontrada.');
    const live = await getLivePlayers(ctx);
    const online = new Set((live ?? []).map((p) => p.identifier));
    const ids = m.members.map((x) => x.identifier).filter((x): x is string => Boolean(x));
    const chars = ids.length ? await queryList<{ identifier: string; firstname: string | null; lastname: string | null; job: string | null }>(ctx.db.fivem,
      'SELECT identifier, firstname, lastname, job FROM users WHERE identifier IN (?)', [ids]) : [];
    const cm = new Map(chars.map((c) => [c.identifier, c]));
    const settings = await queryOne(ctx.db.intranet, 'SELECT logo_url, notes, updated_at FROM intranet_mafia_settings WHERE source = ? AND mafia_id = ?', [m.source, m.id]);
    const history = await queryList(ctx.db.intranet, "SELECT uuid, actor_label, action, reason, created_at FROM intranet_audit_logs WHERE module = 'mafias' AND entity_id = ? ORDER BY id DESC LIMIT 50", [`${m.source}:${m.id}`]);
    const vehicles = await queryList(ctx.db.fivem, 'SELECT plate, `stored`, impound, JSON_VALUE(vehicle, \'$.model\') AS model_hash FROM owned_vehicles WHERE job = ?', [m.name]);
    return {
      ...m, settings, history, vehicles, liveAvailable: Boolean(live),
      members: m.members.map((x) => ({
        ...x, characterName: x.identifier ? ([cm.get(x.identifier)?.firstname, cm.get(x.identifier)?.lastname].filter(Boolean).join(' ') || null) : null,
        characterExists: x.identifier ? cm.has(x.identifier) : false, online: live && x.identifier ? online.has(x.identifier) : null,
      })),
      slots: m.source === 'mrv_mafias' ? { extraSlots: m.extraSlots, note: 'El cupo base depende de la configuración del recurso mrv_mafias (no almacenado en SQL).' } : null,
    };
  });

  app.get('/:source/:id/inventory', { config: { permission: 'mafias.view_inventory' }, schema: { tags: ['mafias'], params } }, async (req) => {
    const m = (await loadMafias(ctx)).find((x) => x.source === req.params.source && x.id === req.params.id);
    if (!m) throw notFound('Mafia no encontrada.');
    const result: { source: string; label: string; items: unknown[]; lastUpdated: unknown }[] = [];
    // ox_inventory: stash cuyo nombre coincide con la mafia (verificado en el dump: stash "la28").
    const stashes = await queryList<{ owner: string | null; name: string; data: string | null; lastupdated: Date | null }>(ctx.db.fivem,
      'SELECT owner, name, data, lastupdated FROM ox_inventory WHERE name = ? OR owner = ?', [m.name, m.name]);
    const all = stashes.flatMap((s) => parseOxInventory(s.data).items);
    const catalog = await loadItemCatalog(ctx, all.map((i) => i.name));
    for (const s of stashes) {
      result.push({ source: 'ox_inventory', label: `Stash "${s.name}"`, items: parseOxInventory(s.data).items.map((i) => ({ ...i, def: catalog.get(i.name.toLowerCase()) ?? null })), lastUpdated: s.lastupdated });
    }
    if (m.source === 'arg_mafias') {
      const row = await queryOne<{ inventory_members: string; inventory_boss: string }>(ctx.db.fivem, 'SELECT inventory_members, inventory_boss FROM arg_mafias WHERE id = ?', [m.id]);
      for (const [col, label] of [['inventory_members', 'Inventario de miembros'], ['inventory_boss', 'Inventario de jefatura']] as const) {
        const p = safeJsonParse<unknown>(row?.[col]);
        result.push({ source: `arg_mafias.${col}`, label, items: p.ok && Array.isArray(p.value) ? p.value : [], lastUpdated: null });
      }
    }
    return { inventories: result, note: m.source === 'mrv_mafias' ? 'mrv_mafias no tiene columnas de inventario: se muestra el stash de ox_inventory asociado por nombre.' : null };
  });

  app.put('/:source/:id/settings', {
    config: { permission: 'mafias.manage' },
    schema: { tags: ['mafias'], params, body: z.object({ logoUrl: z.string().url().startsWith('https://').max(255).nullable(), notes: z.string().max(1000).nullable(), reason: reasonSchema }) },
  }, async (req) => {
    const m = (await loadMafias(ctx)).find((x) => x.source === req.params.source && x.id === req.params.id);
    if (!m) throw notFound('Mafia no encontrada.');
    await execute(ctx.db.intranet, `INSERT INTO intranet_mafia_settings (source, mafia_id, logo_url, notes, updated_by) VALUES (?,?,?,?,?)
      ON DUPLICATE KEY UPDATE logo_url=VALUES(logo_url), notes=VALUES(notes), updated_by=VALUES(updated_by)`, [m.source, m.id, req.body.logoUrl, req.body.notes, req.principal!.userId]);
    await audit(req, { action: 'mafia.settings_update', module: 'mafias', entityType: 'mafia', entityId: `${m.source}:${m.id}`, reason: req.body.reason, after: { logoUrl: req.body.logoUrl, notes: req.body.notes } });
    return { ok: true };
  });

  // ── Gestión de mafias del recurso activo (mrv_mafias) vía intranet_bridge ─────────────
  // Todas las escrituras las ejecuta el recurso de mafias en FiveM (exports de server/intranet_api.lua),
  // para que memoria, base de datos, stashes y clientes queden sincronizados. Aquí solo se valida y se registra.
  const rgb = z.object({ r: z.number().int().min(0).max(255), g: z.number().int().min(0).max(255), b: z.number().int().min(0).max(255) });
  const mrvParams = z.object({ id: z.coerce.number().int().positive() });

  async function loadMrv(id: number) {
    const m = (await loadMafias(ctx)).find((x) => x.source === 'mrv_mafias' && x.id === id);
    if (!m) throw notFound('Mafia no encontrada en mrv_mafias.');
    return m;
  }

  async function characterName(identifier: string): Promise<string> {
    const u = await queryOne<{ firstname: string | null; lastname: string | null }>(ctx.db.fivem, 'SELECT firstname, lastname FROM users WHERE identifier = ?', [identifier]);
    if (!u) throw badRequest('El personaje no existe en users.');
    return [u.firstname, u.lastname].filter(Boolean).join(' ').slice(0, 60) || identifier.slice(0, 8);
  }

  async function requestMafiaOp(req: FastifyRequest, type: BridgeActionType, mafiaName: string, payload: Record<string, unknown>, reason: string, target: string | null, before: unknown = null) {
    const p = req.principal!;
    const actionId = randomUUID();
    await execute(ctx.db.intranet,
      'INSERT INTO intranet_mafia_history (mafia_name, operation, action_id, target_identifier, before_data, reason, requested_by) VALUES (?,?,?,?,?,?,?)',
      [mafiaName, type, actionId, target, before ? JSON.stringify(before) : null, reason, p.userId]);
    try {
      await enqueueAction(ctx, p, type, payload, reason, target, { dedicated: true, id: actionId });
    } catch (err) {
      await execute(ctx.db.intranet, 'DELETE FROM intranet_mafia_history WHERE action_id = ?', [actionId]);
      throw err;
    }
    await audit(req, { action: `mafia.${type.replace(/^mafia_/, '')}_requested`, module: 'mafias', entityType: 'mafia', entityId: mafiaName, reason, before, after: { actionId, ...payload } });
    return { ok: true, actionId, status: 'pending' as const };
  }

  app.post('/mrv', {
    config: { permission: 'mafias.create' },
    schema: {
      tags: ['mafias'], summary: 'Crear mafia en mrv_mafias (se ejecuta en FiveM)',
      body: z.object({
        name: mafiaNameSchema, level: z.number().int().min(1).max(4), expirationDays: z.number().int().min(1).max(3650),
        leaderIdentifier: characterIdentifierSchema.nullable(), points: mafiaPointsSchema,
        vehicleColor: z.object({ primaryColor: rgb, secondaryColor: rgb }), vehicles: z.array(vehicleModelSchema).max(50).default([]), reason: reasonSchema,
      }),
    },
  }, async (req) => {
    const b = req.body;
    if (!b.points.garage || !b.points.inventory) throw badRequest('El garaje y el inventario son obligatorios.');
    const exists = await queryOne(ctx.db.fivem, 'SELECT id FROM mrv_mafias WHERE name = ?', [b.name]);
    if (exists) throw conflict('Ya existe una mafia con ese nombre.');
    const pending = await queryOne(ctx.db.intranet, "SELECT id FROM intranet_mafia_history WHERE mafia_name = ? AND operation = 'mafia_create' AND status = 'pending'", [b.name]);
    if (pending) throw conflict('Ya hay una creación pendiente con ese nombre.');
    let leader: { identifier: string; name: string } | null = null;
    if (b.leaderIdentifier) {
      const inOther = (await loadMafias(ctx)).find((m) => m.members.some((x) => x.identifier === b.leaderIdentifier));
      if (inOther) throw conflict(`El jefe elegido ya pertenece a la mafia «${inOther.displayName}».`);
      leader = { identifier: b.leaderIdentifier, name: await characterName(b.leaderIdentifier) };
    }
    return requestMafiaOp(req, 'mafia_create', b.name, {
      name: b.name, level: b.level, expirationDays: b.expirationDays, leader, points: b.points, vehicleColor: b.vehicleColor, vehicles: [...new Set(b.vehicles)],
    }, b.reason, leader?.identifier ?? null);
  });

  app.post('/mrv_mafias/:id/update', {
    config: { permission: 'mafias.create' },
    schema: { tags: ['mafias'], params: mrvParams, body: z.object({
      level: z.number().int().min(1).max(4).optional(), expirationDays: z.number().int().min(1).max(3650).optional(), points: mafiaPointsSchema.optional(),
      vehicleColor: z.object({ primaryColor: rgb, secondaryColor: rgb }).optional(), reason: reasonSchema,
    }) },
  }, async (req) => {
    const m = await loadMrv(req.params.id);
    const { reason, ...changes } = req.body;
    if (!Object.values(changes).some((v) => v !== undefined)) throw badRequest('No hay cambios para aplicar.');
    return requestMafiaOp(req, 'mafia_update', m.name, { name: m.name, ...changes }, reason, null, { level: m.level, expirationDate: m.expirationDate });
  });

  app.post('/mrv_mafias/:id/members', {
    config: { permission: 'mafias.members' },
    schema: { tags: ['mafias'], params: mrvParams, body: z.object({ identifier: characterIdentifierSchema, rank: z.union([z.literal(0), z.literal(1)]), reason: reasonSchema }) },
  }, async (req) => {
    const m = await loadMrv(req.params.id);
    const { identifier, rank, reason } = req.body;
    const other = (await loadMafias(ctx)).find((x) => x.name !== m.name && x.members.some((mm) => mm.identifier === identifier));
    if (other) throw conflict(`El personaje ya pertenece a la mafia «${other.displayName}».`);
    const current = m.members.find((x) => x.identifier === identifier);
    if (current && current.rank === rank) throw conflict('El integrante ya tiene ese rango.');
    return requestMafiaOp(req, 'mafia_member_set', m.name, { name: m.name, identifier, rank, memberName: await characterName(identifier) }, reason, identifier, current ? { rank: current.rank } : null);
  });

  app.post('/mrv_mafias/:id/members/remove', {
    config: { permission: 'mafias.members' },
    schema: { tags: ['mafias'], params: mrvParams, body: z.object({ identifier: characterIdentifierSchema, reason: reasonSchema }) },
  }, async (req) => {
    const m = await loadMrv(req.params.id);
    const current = m.members.find((x) => x.identifier === req.body.identifier);
    if (!current) throw notFound('El personaje no es integrante de esta mafia.');
    return requestMafiaOp(req, 'mafia_member_remove', m.name, { name: m.name, identifier: req.body.identifier }, req.body.reason, req.body.identifier, { rank: current.rank, name: current.name });
  });

  app.post('/mrv_mafias/:id/vehicles', {
    config: { permission: 'mafias.assets' },
    schema: { tags: ['mafias'], params: mrvParams, body: z.object({ model: vehicleModelSchema, op: z.enum(['add', 'remove']), reason: reasonSchema }) },
  }, async (req) => {
    const m = await loadMrv(req.params.id);
    const has = (m.vehicleList ?? []).includes(req.body.model);
    if (req.body.op === 'add' && has) throw conflict('El vehículo ya está en la mafia.');
    if (req.body.op === 'remove' && !has) throw notFound('El vehículo no está en la mafia.');
    return requestMafiaOp(req, req.body.op === 'add' ? 'mafia_vehicle_add' : 'mafia_vehicle_remove', m.name, { name: m.name, model: req.body.model }, req.body.reason, null, { vehicleList: m.vehicleList });
  });

  app.post('/mrv_mafias/:id/stash', {
    config: { permission: 'mafias.assets' },
    schema: { tags: ['mafias'], params: mrvParams, body: z.object({
      stash: z.enum(['main', 'boss']), item: z.string().regex(/^[A-Za-z0-9_]{1,64}$/), count: z.number().int().min(-100_000).max(100_000).refine((n) => n !== 0, 'La cantidad no puede ser 0'), reason: reasonSchema,
    }) },
  }, async (req) => {
    const m = await loadMrv(req.params.id);
    const catalog = await loadItemCatalog(ctx, [req.body.item]);
    if (!catalog.get(req.body.item.toLowerCase())) throw badRequest('El objeto no existe en el catálogo sincronizado de ox_inventory.');
    return requestMafiaOp(req, 'mafia_stash_item', m.name, { name: m.name, stash: req.body.stash, item: req.body.item, count: req.body.count }, req.body.reason, null);
  });

  app.get('/mrv_mafias/:id/operations', { config: { permission: 'mafias.view' }, schema: { tags: ['mafias'], params: mrvParams } }, async (req) => {
    const m = await loadMrv(req.params.id);
    const rows = await query(ctx.db.intranet,
      `SELECT h.id, h.operation, h.status, h.target_identifier, h.before_data, h.after_data, h.reason, h.error, h.created_at, h.finished_at, u.display_name AS requested_by
         FROM intranet_mafia_history h LEFT JOIN intranet_users u ON u.id = h.requested_by WHERE h.mafia_name = ? ORDER BY h.created_at DESC LIMIT 200`, [m.name]);
    return { items: rows.map((r) => ({ ...r, before_data: asJson(r.before_data), after_data: asJson(r.after_data) })), levels: MAFIA_LEVELS };
  });
};

export default mafiasRoutes;
