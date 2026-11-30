import { execute, queryList, queryOne } from '@intranet/database';
import { parseOxInventory, reasonSchema, safeJsonParse } from '@intranet/shared';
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
};

export default mafiasRoutes;
