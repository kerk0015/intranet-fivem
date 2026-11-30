import { likeEscape, query, queryList, queryOne, safeSort } from '@intranet/database';
import {
  extractWeapons, joaatVariants, normalizeModelHash, paginationQuery, parseJsonOr, parseOxInventory, safeJsonParse, isRecord,
} from '@intranet/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { notFound } from '../lib/errors.js';
import { loadItemCatalog } from '../lib/items.js';
import { loadVehicleModels } from '../lib/vehicles.js';

const plateParam = z.object({ plate: z.string().min(1).max(20) });
const VEHICLE_SORTS = { plate: 'v.plate', owner: 'u.lastname', type: 'v.type', job: 'v.job' } as const;

/** Propiedades sensibles que nunca se devuelven de las props del vehículo. */
function vehicleProps(raw: unknown): Record<string, unknown> | null {
  const p = safeJsonParse<unknown>(raw);
  return p.ok && isRecord(p.value) ? p.value : null;
}

const assetsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  // ── Vehículos ──────────────────────────────────────────────────────────────────────
  app.get('/vehicles', {
    config: { permission: 'vehicles.view' },
    schema: { tags: ['vehicles'], querystring: paginationQuery.extend({ category: z.string().max(60).optional(), job: z.string().max(64).optional(), impounded: z.enum(['true', 'false']).optional() }) },
  }, async (req) => {
    const { page, pageSize, q, sort, dir, category, job, impounded } = req.query;
    const models = await loadVehicleModels(ctx);
    const where: string[] = [];
    const params: unknown[] = [];
    if (q) {
      const like = `%${likeEscape(q)}%`;
      const hashes = [...models.values()].filter((m) => m.model.toLowerCase().includes(q.toLowerCase()) || m.name.toLowerCase().includes(q.toLowerCase())).flatMap((m) => joaatVariants(m.model));
      const or = ['v.plate LIKE ?', "CONCAT_WS(' ', u.firstname, u.lastname) LIKE ?", 'v.owner = ?'];
      params.push(like, like, q.toLowerCase());
      if (hashes.length) { or.push("JSON_VALUE(v.vehicle, '$.model') IN (?)"); params.push(hashes); }
      where.push(`(${or.join(' OR ')})`);
    }
    if (category) {
      const hashes = [...models.values()].filter((m) => m.category === category).flatMap((m) => joaatVariants(m.model));
      if (!hashes.length) return { items: [], total: 0, page, pageSize };
      where.push("JSON_VALUE(v.vehicle, '$.model') IN (?)"); params.push(hashes);
    }
    if (job) { where.push('v.job = ?'); params.push(job); }
    if (impounded) where.push(impounded === 'true' ? 'COALESCE(v.impound, 0) <> 0' : 'COALESCE(v.impound, 0) = 0');
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const from = 'FROM owned_vehicles v LEFT JOIN users u ON u.identifier = v.owner';
    const total = Number((await queryList<{ c: number }>(ctx.db.fivem, `SELECT COUNT(*) AS c ${from} ${w}`, params))[0]?.c ?? 0);
    const rows = await queryList<Record<string, unknown>>(ctx.db.fivem,
      `SELECT v.plate, v.owner, v.type, v.job, v.\`stored\`, v.impound, v.parking, JSON_VALUE(v.vehicle, '$.model') AS model_hash,
              u.firstname, u.lastname ${from} ${w} ORDER BY ${safeSort(sort, VEHICLE_SORTS, 'v.plate')} ${dir === 'asc' ? 'ASC' : 'DESC'} LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize]);
    return {
      items: rows.map((r) => {
        const m = models.get(normalizeModelHash(r['model_hash']) ?? -1);
        return {
          plate: r['plate'], owner: r['owner'], ownerName: [r['firstname'], r['lastname']].filter(Boolean).join(' ') || null,
          type: r['type'], job: r['job'], stored: Number(r['stored']) === 1, impounded: Number(r['impound'] ?? 0) !== 0, parking: r['parking'],
          modelHash: r['model_hash'], model: m?.model ?? null, modelName: m?.name ?? null, category: m?.categoryLabel ?? m?.category ?? null,
        };
      }),
      total, page, pageSize, imageBaseUrl: ctx.cfg.VEHICLE_IMAGE_BASE_URL || null,
    };
  });

  app.get('/vehicles/categories', { config: { permission: 'vehicles.view' }, schema: { tags: ['vehicles'] } }, async () =>
    query(ctx.db.fivem, 'SELECT name, MAX(label) AS label FROM vehicle_categories GROUP BY name ORDER BY label'));

  app.get('/vehicles/:plate', { config: { permission: 'vehicles.view' }, schema: { tags: ['vehicles'], params: plateParam } }, async (req) => {
    const v = await queryOne<Record<string, unknown>>(ctx.db.fivem,
      'SELECT v.*, u.firstname, u.lastname FROM owned_vehicles v LEFT JOIN users u ON u.identifier = v.owner WHERE v.plate = ?', [req.params.plate]);
    if (!v) throw notFound('Vehículo no encontrado.');
    const props = vehicleProps(v['vehicle']);
    const models = await loadVehicleModels(ctx);
    const m = models.get(normalizeModelHash(props?.['model']) ?? -1);
    const trunk = parseOxInventory(v['trunk']);
    const glovebox = parseOxInventory(v['glovebox']);
    const legacyTrunk = await queryOne<{ items: string | null }>(ctx.db.fivem, 'SELECT items FROM inventory_trunk WHERE plate = ?', [req.params.plate]);
    const legacyGlove = await queryOne<{ items: string | null }>(ctx.db.fivem, 'SELECT items FROM inventory_glovebox WHERE plate = ?', [req.params.plate]);
    const catalog = await loadItemCatalog(ctx, [...trunk.items, ...glovebox.items].map((i) => i.name));
    const enrich = (items: ReturnType<typeof parseOxInventory>['items']) => items.map((i) => ({ ...i, def: catalog.get(i.name.toLowerCase()) ?? null }));
    const sold = await query(ctx.db.fivem, 'SELECT client, model, soldby, date FROM vehicle_sold WHERE plate = ? ORDER BY id DESC', [req.params.plate]);
    const rented = await query(ctx.db.fivem, 'SELECT vehicle, player_name, base_price, rent_price FROM rented_vehicles WHERE plate = ?', [req.params.plate]);
    const mechanic = await queryOne<{ data: string }>(ctx.db.fivem, 'SELECT data FROM kaves_mechanics WHERE plate = ?', [req.params.plate]);
    const mods = props ? Object.fromEntries(Object.entries(props).filter(([k, val]) => k.startsWith('mod') && val !== -1 && val !== false)) : {};
    return {
      plate: v['plate'], owner: v['owner'], ownerName: [v['firstname'], v['lastname']].filter(Boolean).join(' ') || null,
      type: v['type'], job: v['job'], stored: Number(v['stored']) === 1, impounded: Number(v['impound'] ?? 0) !== 0, parking: v['parking'],
      model: m ?? null, modelHash: props?.['model'] ?? null,
      condition: props ? { bodyHealth: props['bodyHealth'] ?? null, engineHealth: props['engineHealth'] ?? null, tankHealth: props['tankHealth'] ?? null, fuelLevel: props['fuelLevel'] ?? null, dirtLevel: props['dirtLevel'] ?? null } : null,
      modifications: mods, colors: props ? { primary: props['color1'] ?? null, secondary: props['color2'] ?? null, pearlescent: props['pearlescentColor'] ?? null, wheels: props['wheelColor'] ?? null, windowTint: props['windowTint'] ?? null } : null,
      mechanicUpgrades: mechanic ? parseJsonOr<Record<string, unknown>>(mechanic.data, {}) : null,
      inventories: {
        trunk: { source: 'owned_vehicles.trunk (ox_inventory)', items: enrich(trunk.items) },
        glovebox: { source: 'owned_vehicles.glovebox (ox_inventory)', items: enrich(glovebox.items) },
        legacyTrunk: legacyTrunk ? { source: 'inventory_trunk (recurso legacy)', items: parseOxInventory(legacyTrunk.items).items } : null,
        legacyGlovebox: legacyGlove ? { source: 'inventory_glovebox (recurso legacy)', items: parseOxInventory(legacyGlove.items).items } : null,
      },
      history: { sales: sold, rentals: rented, note: sold.length || rented.length ? null : 'No existe una fuente que registre historial adicional de este vehículo.' },
      imageBaseUrl: ctx.cfg.VEHICLE_IMAGE_BASE_URL || null,
    };
  });

  // ── Propiedades ────────────────────────────────────────────────────────────────────
  app.get('/properties', { config: { permission: 'properties.view' }, schema: { tags: ['properties'], querystring: z.object({ q: z.string().max(80).optional() }) } }, async (req) => {
    const like = req.query.q ? `%${likeEscape(req.query.q)}%` : '%';
    const houses = await query<Record<string, unknown>>(ctx.db.fivem,
      `SELECT h.id, h.house, h.owner, h.citizenid, h.keyholders, h.rented, h.rentPrice, h.rentable, h.purchasable, h.creditPrice,
              u.firstname, u.lastname, l.label, l.coords, l.price, l.tier, l.garage IS NOT NULL AS has_garage
         FROM player_houses h LEFT JOIN users u ON u.identifier = CONVERT(h.owner USING utf8mb4) COLLATE utf8mb4_unicode_ci
         LEFT JOIN houselocations l ON CONVERT(l.name USING utf8mb4) COLLATE utf8mb4_general_ci = h.house
        WHERE h.house LIKE ? OR CONCAT_WS(' ', u.firstname, u.lastname) LIKE ? ORDER BY h.house LIMIT 500`, [like, like]);
    const bills = await query<{ house: string; pending: number; total: number }>(ctx.db.fivem,
      'SELECT house, SUM(payed = 0) AS pending, SUM(IF(payed = 0, total, 0)) AS total FROM house_bills GROUP BY house');
    const billMap = new Map(bills.map((b) => [b.house, b]));
    const esx = await query<Record<string, unknown>>(ctx.db.fivem,
      `SELECT p.id, p.name, p.label, p.price, p.entering, o.owner, o.rented, o.price AS paid_price, u.firstname, u.lastname
         FROM properties p LEFT JOIN owned_properties o ON o.name = p.name LEFT JOIN users u ON u.identifier = CONVERT(o.owner USING utf8mb4) COLLATE utf8mb4_unicode_ci
        WHERE p.label LIKE ? OR p.name LIKE ? ORDER BY p.label LIMIT 500`, [like, like]);
    const coords = (raw: unknown) => {
      const c = parseJsonOr<Record<string, unknown>>(raw, {}, isRecord);
      return typeof c['x'] === 'number' && typeof c['y'] === 'number' ? { x: c['x'], y: c['y'] } : null;
    };
    return {
      note: 'Ubicaciones virtuales dentro del mapa de GTA V. No se registran ni muestran ubicaciones reales de los jugadores.',
      housing: houses.map((h) => ({
        source: 'player_houses', id: h['id'], name: h['label'] ?? h['house'], house: h['house'], owner: h['owner'],
        ownerName: [h['firstname'], h['lastname']].filter(Boolean).join(' ') || null, keyholders: parseJsonOr<string[]>(h['keyholders'], [], Array.isArray).length,
        rented: Boolean(h['rented']), rentPrice: h['rentPrice'], price: h['price'] ?? null, garage: Boolean(h['has_garage']),
        bills: billMap.get(String(h['house'])) ?? null, location: coords(h['coords']),
      })),
      esxProperties: esx.map((p) => ({
        source: 'properties', id: p['id'], name: p['label'] ?? p['name'], owner: p['owner'], ownerName: [p['firstname'], p['lastname']].filter(Boolean).join(' ') || null,
        price: p['price'], rented: p['rented'] === null ? null : Number(p['rented']) === 1, location: coords(p['entering']),
      })),
    };
  });

  app.get('/properties/house/:house', { config: { permission: 'properties.view' }, schema: { tags: ['properties'], params: z.object({ house: z.string().min(1).max(100) }) } }, async (req) => {
    const rows = await query<Record<string, unknown>>(ctx.db.fivem, 'SELECT id, house, owner, citizenid, keyholders, rented, rentPrice, rentable, purchasable, credit, creditPrice FROM player_houses WHERE house = ?', [req.params.house]);
    if (!rows.length) throw notFound('Propiedad no encontrada.');
    const holders = [...new Set(rows.flatMap((r) => parseJsonOr<string[]>(r['keyholders'], [], Array.isArray)))].filter((x) => /^[0-9a-f]{40}$/i.test(String(x)));
    const names = holders.length ? await queryList<{ identifier: string; firstname: string; lastname: string }>(ctx.db.fivem, 'SELECT identifier, firstname, lastname FROM users WHERE identifier IN (?)', [holders]) : [];
    const bills = await query(ctx.db.fivem, 'SELECT id, total, breakdown, payed, payed_by, `date` FROM house_bills WHERE house = ? ORDER BY `date` DESC LIMIT 100', [req.params.house]);
    const rents = await query(ctx.db.fivem, 'SELECT identifier, payed, `date` FROM house_rents WHERE house = ? ORDER BY `date` DESC LIMIT 100', [req.params.house]);
    const location = await queryOne(ctx.db.fivem, 'SELECT label, coords, price, tier, garage, description FROM houselocations WHERE name = ?', [req.params.house]);
    const stash = await queryList(ctx.db.fivem, 'SELECT name, lastupdated FROM ox_inventory WHERE name LIKE ?', [`%${likeEscape(req.params.house)}%`]);
    return {
      house: req.params.house, records: rows.map((r) => ({ ...r, keyholders: undefined })),
      keyholders: holders.map((h) => ({ identifier: h, name: names.find((n) => n.identifier === h) ? `${names.find((n) => n.identifier === h)!.firstname} ${names.find((n) => n.identifier === h)!.lastname}` : null })),
      bills: bills.map((b) => ({ ...b, breakdown: parseJsonOr<Record<string, unknown>>(b['breakdown'], {}, isRecord) })), rents, location, stashes: stash,
    };
  });

  // ── Inventarios y armas ───────────────────────────────────────────────────────────
  app.get('/inventories/stashes', { config: { permission: 'inventories.view' }, schema: { tags: ['inventories'], querystring: paginationQuery } }, async (req) => {
    const { page, pageSize, q } = req.query;
    const like = q ? `%${likeEscape(q)}%` : '%';
    const total = Number((await queryOne<{ c: number }>(ctx.db.fivem, 'SELECT COUNT(*) AS c FROM ox_inventory WHERE name LIKE ? OR owner LIKE ?', [like, like]))?.c ?? 0);
    const rows = await queryList<{ owner: string | null; name: string; data: string | null; lastupdated: Date | null }>(ctx.db.fivem,
      'SELECT owner, name, data, lastupdated FROM ox_inventory WHERE name LIKE ? OR owner LIKE ? ORDER BY lastupdated DESC LIMIT ? OFFSET ?', [like, like, pageSize, (page - 1) * pageSize]);
    return { system: 'ox_inventory', total, page, pageSize, items: rows.map((r) => { const inv = parseOxInventory(r.data); return { owner: r.owner || null, name: r.name, slots: inv.items.length, totalCount: inv.items.reduce((s, i) => s + i.count, 0), valid: inv.valid, lastUpdated: r.lastupdated }; }) };
  });

  app.get('/inventories/stashes/:name', { config: { permission: 'inventories.view' }, schema: { tags: ['inventories'], params: z.object({ name: z.string().min(1).max(100) }), querystring: z.object({ owner: z.string().max(60).optional() }) } }, async (req) => {
    const row = await queryOne<{ owner: string | null; name: string; data: string | null; lastupdated: Date | null }>(ctx.db.fivem,
      'SELECT owner, name, data, lastupdated FROM ox_inventory WHERE name = ? AND COALESCE(owner, \'\') = ?', [req.params.name, req.query.owner ?? '']);
    if (!row) throw notFound('Stash no encontrado.');
    const inv = parseOxInventory(row.data);
    const catalog = await loadItemCatalog(ctx, inv.items.map((i) => i.name));
    return { ...row, data: undefined, items: inv.items.map((i) => ({ ...i, def: catalog.get(i.name.toLowerCase()) ?? null })), imageBaseUrl: ctx.cfg.ITEM_IMAGE_BASE_URL || null };
  });

  app.get('/inventories/item-holders', {
    config: { permission: 'inventories.view' },
    schema: { tags: ['inventories'], summary: 'Busca qué personajes poseen un objeto (ox_inventory)', querystring: z.object({ item: z.string().regex(/^[A-Za-z0-9_-]{2,60}$/) }) },
  }, async (req) => {
    const needle = `%"name":"${likeEscape(req.query.item)}"%`;
    const rows = await queryList<{ identifier: string; firstname: string | null; lastname: string | null; inventory: string }>(ctx.db.fivem,
      'SELECT identifier, firstname, lastname, inventory FROM users WHERE inventory LIKE ? LIMIT 200', [needle]);
    return rows.map((r) => {
      const items = parseOxInventory(r.inventory).items.filter((i) => i.name.toLowerCase() === req.query.item.toLowerCase());
      return { identifier: r.identifier, name: [r.firstname, r.lastname].filter(Boolean).join(' '), count: items.reduce((s, i) => s + i.count, 0) };
    }).filter((r) => r.count > 0).sort((a, b) => b.count - a.count);
  });

  app.get('/weapons', {
    config: { permission: 'weapons.view' },
    schema: { tags: ['weapons'], summary: 'Armas virtuales (búsqueda por serie, arma o propietario)', querystring: z.object({ q: z.string().trim().min(2).max(60) }) },
  }, async (req) => {
    const q = req.query.q;
    const like = `%${likeEscape(q)}%`;
    const users = await queryList<{ identifier: string; firstname: string | null; lastname: string | null; inventory: string }>(ctx.db.fivem,
      `SELECT identifier, firstname, lastname, inventory FROM users WHERE inventory LIKE '%WEAPON\\_%' AND (inventory LIKE ? OR CONCAT_WS(' ', firstname, lastname) LIKE ?) LIMIT 300`, [like, like]);
    const stashes = await queryList<{ owner: string | null; name: string; data: string; lastupdated: Date | null }>(ctx.db.fivem,
      `SELECT owner, name, data, lastupdated FROM ox_inventory WHERE data LIKE '%WEAPON\\_%' AND (data LIKE ? OR name LIKE ?) LIMIT 100`, [like, like]);
    const dead = await queryList<{ identifier: string; items: string }>(ctx.db.fivem, `SELECT identifier, items FROM dead_players WHERE items LIKE ? LIMIT 100`, [like]);
    const ql = q.toLowerCase();
    const match = (w: ReturnType<typeof extractWeapons>[number], ownerName: string) =>
      w.name.toLowerCase().includes(ql) || (w.serial ?? '').toLowerCase().includes(ql) || ownerName.toLowerCase().includes(ql) || (w.registered ?? '').toLowerCase().includes(ql);
    const out: Record<string, unknown>[] = [];
    for (const u of users) {
      const name = [u.firstname, u.lastname].filter(Boolean).join(' ');
      for (const w of extractWeapons(parseOxInventory(u.inventory).items)) if (match(w, name)) out.push({ ...w, inventoryType: 'player', inventory: u.identifier, ownerName: name, lastUpdated: null });
    }
    for (const s of stashes) for (const w of extractWeapons(parseOxInventory(s.data).items)) if (match(w, s.name)) out.push({ ...w, inventoryType: 'stash', inventory: s.name, ownerName: s.owner || null, lastUpdated: s.lastupdated });
    for (const d of dead) for (const w of extractWeapons(parseOxInventory(d.items).items)) if (match(w, '')) out.push({ ...w, inventoryType: 'dead_players', inventory: d.identifier, ownerName: null, lastUpdated: null });
    const catalog = await loadItemCatalog(ctx, out.map((w) => String(w['name'])));
    return { items: out.slice(0, 500).map((w) => ({ ...w, label: catalog.get(String(w['name']).toLowerCase())?.label ?? null })), truncated: out.length > 500, imageBaseUrl: ctx.cfg.ITEM_IMAGE_BASE_URL || null };
  });

  // ── Economía ───────────────────────────────────────────────────────────────────────
  app.get('/economy', { config: { permission: 'economy.view' }, schema: { tags: ['economy'] } }, async () => {
    const cached = await ctx.kv.get('cache:economy');
    if (cached) return JSON.parse(cached) as unknown;
    const totals = await queryOne<Record<string, unknown>>(ctx.db.fivem, `SELECT COUNT(*) AS players,
        SUM(CAST(JSON_VALUE(accounts, '$.money') AS DECIMAL(20,0))) AS cash, SUM(CAST(JSON_VALUE(accounts, '$.bank') AS DECIMAL(20,0))) AS bank,
        SUM(CAST(JSON_VALUE(accounts, '$.black_money') AS DECIMAL(20,0))) AS black_money, SUM(CAST(JSON_VALUE(accounts, '$.vip') AS DECIMAL(20,0))) AS vip_coins,
        SUM(JSON_VALID(accounts) = 0 OR accounts IS NULL) AS invalid_accounts FROM users`);
    const societies = await queryOne<{ total: string; count: number }>(ctx.db.fivem,
      'SELECT SUM(money) AS total, COUNT(*) AS count FROM (SELECT account_name, MAX(money) AS money FROM addon_account_data WHERE owner IS NULL GROUP BY account_name) s');
    const bills = await queryOne<{ count: number; total: string }>(ctx.db.fivem, 'SELECT COUNT(*) AS count, SUM(amount) AS total FROM billing');
    const top = await query(ctx.db.fivem, `SELECT identifier, firstname, lastname, CAST(JSON_VALUE(accounts, '$.bank') AS DECIMAL(20,0)) AS bank,
        CAST(JSON_VALUE(accounts, '$.money') AS DECIMAL(20,0)) AS cash FROM users ORDER BY bank DESC LIMIT 10`);
    const billsBySociety = await query(ctx.db.fivem, "SELECT target, COUNT(*) AS count, SUM(amount) AS total FROM billing WHERE target_type = 'society' GROUP BY target ORDER BY total DESC LIMIT 15");
    const result = {
      totals: { ...totals, societies: societies?.total ?? 0, societyAccounts: societies?.count ?? 0 },
      pendingBills: bills, top, billsBySociety, generatedAt: new Date().toISOString(),
      note: 'Valores de economía IC (moneda virtual del juego). "vip_coins" corresponde a users.accounts.vip.',
    };
    await ctx.kv.set('cache:economy', JSON.stringify(result), 120);
    return result;
  });

  app.get('/societies', { config: { permission: 'societies.view' }, schema: { tags: ['economy'] } }, async () => {
    const rows = await query<{ account_name: string; money: string; rows: number }>(ctx.db.fivem,
      'SELECT account_name, MAX(money) AS money, COUNT(*) AS `rows` FROM addon_account_data WHERE owner IS NULL GROUP BY account_name ORDER BY MAX(money) DESC');
    const labels = await query<{ name: string; label: string }>(ctx.db.fivem, 'SELECT name, MAX(label) AS label FROM addon_account GROUP BY name');
    const lm = new Map(labels.map((l) => [l.name, l.label]));
    return rows.map((r) => ({ account: r.account_name, label: lm.get(r.account_name) ?? r.account_name, money: Number(r.money), duplicatedRows: Number(r.rows) > 1 ? Number(r.rows) : 0 }));
  });

  app.get('/vip', { config: { permission: 'vip.view' }, schema: { tags: ['vip'] } }, async () => {
    // Los códigos canjeables (vip_code, code) son credenciales: nunca se exponen.
    const tropi = await query(ctx.db.fivem, "SELECT id, identifier, type_vip, vipcoins, bank, armoryvip, vehicleshopvip, inventoryLimit, expiration, whenused FROM tropi_vip WHERE identifier <> 'sinuso' ORDER BY expiration DESC LIMIT 500");
    const nord = await query(ctx.db.fivem, 'SELECT id, identifier, type_vip, vipcoins, bank, armoryvip, vehicleshopvip, inventoryLimit, expiration, whenused FROM nord_vip ORDER BY expiration DESC LIMIT 500');
    const levels = await query(ctx.db.fivem, 'SELECT identifier, viplevel, vip_duration, pvp FROM vip_players ORDER BY viplevel DESC LIMIT 500');
    const unredeemed = await queryOne(ctx.db.fivem, "SELECT (SELECT COUNT(*) FROM tropi_vip WHERE identifier = 'sinuso') AS tropi, (SELECT COUNT(*) FROM tropi_store_codes WHERE redeemed_at IS NULL) AS store, (SELECT COUNT(*) FROM nord_store_codes WHERE redeemed_at IS NULL) AS nord_store");
    return { tropiVip: tropi, nordVip: nord, vipLevels: levels, unredeemedCodes: unredeemed };
  });
};

export default assetsRoutes;
