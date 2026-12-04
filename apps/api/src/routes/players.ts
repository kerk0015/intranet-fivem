import { likeEscape, query, queryList, queryOne, safeSort } from '@intranet/database';
import {
  detectColumnMismatch, extractWeapons, normalizeIdentifier, parseJsonOr, paginationQuery, parseEsxAccounts, parseEsxStatus, parseOxInventory,
  parseWarns, safeJsonParse, toStrictInt,
} from '@intranet/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { notFound } from '../lib/errors.js';
import { auditSensitiveRead } from '../lib/http.js';
import { getLivePlayer, getLivePlayers } from '../lib/live.js';
import { loadJobCatalog, loadMafias, mafiaIndex } from '../lib/org.js';
import { loadItemCatalog } from '../lib/items.js';
import { hasFivemTable } from '../lib/schema.js';

const identifierParam = z.object({ identifier: z.string().regex(/^[0-9a-f]{40}$/i, 'identifier inválido') });

const SORTS = { name: 'u.firstname', job: 'u.job', disconnect: 'u.last_disconnect', time: 'u.tiempo_acumulado', identifier: 'u.identifier' } as const;

/** Columnas mínimas para listados: NUNCA se seleccionan pincode, skin, position ni avatar completo. */
const LIST_COLUMNS = `u.identifier, u.firstname, u.lastname, u.job, u.job_grade, u.job2, u.job2_grade, u.\`group\`, u.online,
  u.last_server_id, u.last_disconnect, u.tiempo_acumulado, u.is_dead, u.steam, u.steam_id, u.discord_id, u.admin`;

const playersRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  app.get('/', {
    config: { permission: 'players.view' },
    schema: {
      tags: ['players'], summary: 'Directorio de jugadores (paginación y filtros del lado del servidor)',
      querystring: paginationQuery.extend({
        job: z.string().max(64).optional(),
        online: z.enum(['true', 'false']).optional(),
        mafia: z.string().max(80).optional(),
        dead: z.enum(['true', 'false']).optional(),
      }),
    },
  }, async (req) => {
    const { page, pageSize, q, sort, dir, job, online, mafia, dead } = req.query;
    const where: string[] = [];
    const params: unknown[] = [];
    const live = await getLivePlayers(ctx);

    if (q) {
      const or: string[] = [];
      const like = `%${likeEscape(q)}%`;
      or.push("CONCAT_WS(' ', u.firstname, u.lastname) LIKE ?", 'u.job LIKE ?', 'u.job2 LIKE ?');
      params.push(like, like, like);
      const norm = normalizeIdentifier(q);
      if (norm?.type === 'license') { or.push('u.identifier = ?'); params.push(norm.value); }
      if (norm?.type === 'steam64') { or.push('u.steam = ?', 'u.steam_id = ?', 'u.steam_id = ?'); params.push(norm.value, norm.value, norm.fivem); }
      if (norm?.type === 'discord' || /^\d{17,20}$/.test(q)) { or.push('u.discord_id = ?', 'u.discord = ?', 'u.discord = ?'); params.push(q, q, `discord:${q}`); }
      if (/^[0-9a-f]{6,40}$/i.test(q)) { or.push('u.identifier LIKE ?'); params.push(`${likeEscape(q.toLowerCase())}%`); }
      // ID de sesión de FiveM: solo válido con datos en vivo del bridge.
      if (/^\d{1,5}$/.test(q) && live) {
        const hit = live.find((p) => p.serverId === Number(q));
        if (hit) { or.push('u.identifier = ?'); params.push(hit.identifier); }
      }
      where.push(`(${or.join(' OR ')})`);
    }
    if (job) { where.push('(u.job = ? OR u.job2 = ?)'); params.push(job, job); }
    if (dead) { where.push('u.is_dead = ?'); params.push(dead === 'true' ? 1 : 0); }
    if (online) {
      if (live) {
        const ids = live.map((p) => p.identifier);
        if (online === 'true') { if (!ids.length) return { items: [], total: 0, page, pageSize, liveAvailable: true }; where.push('u.identifier IN (?)'); params.push(ids); }
        else if (ids.length) { where.push('u.identifier NOT IN (?)'); params.push(ids); }
      } else { where.push('u.online = ?'); params.push(online === 'true' ? 1 : 0); }
    }
    if (mafia) {
      const members = (await loadMafias(ctx)).filter((m) => m.name === mafia || m.displayName === mafia).flatMap((m) => m.members.map((x) => x.identifier)).filter(Boolean);
      if (!members.length) return { items: [], total: 0, page, pageSize, liveAvailable: Boolean(live) };
      where.push('u.identifier IN (?)'); params.push(members);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderCol = safeSort(sort, SORTS, 'u.firstname');
    const total = Number((await queryList<{ c: number }>(ctx.db.fivem, `SELECT COUNT(*) AS c FROM users u ${whereSql}`, params))[0]?.c ?? 0);
    const rows = await queryList<Record<string, unknown>>(ctx.db.fivem,
      `SELECT ${LIST_COLUMNS} FROM users u ${whereSql} ORDER BY ${orderCol} ${dir === 'asc' ? 'ASC' : 'DESC'}, u.identifier LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize]);

    const jobs = new Map((await loadJobCatalog(ctx)).map((j) => [j.name, j.label]));
    const midx = mafiaIndex(await loadMafias(ctx));
    const liveMap = new Map((live ?? []).map((p) => [p.identifier, p]));
    return {
      items: rows.map((r) => {
        const id = String(r['identifier']);
        const lp = liveMap.get(id);
        return {
          identifier: id,
          name: [r['firstname'], r['lastname']].filter(Boolean).join(' ') || null,
          job: r['job'], jobLabel: jobs.get(String(r['job'])) ?? r['job'], jobGrade: toStrictInt(r['job_grade']),
          job2: r['job2'], job2Label: jobs.get(String(r['job2'])) ?? r['job2'], job2Grade: toStrictInt(r['job2_grade']),
          group: r['group'], isDead: Number(r['is_dead']) === 1,
          online: live ? Boolean(lp) : Number(r['online']) === 1,
          onlineSource: live ? 'bridge' : 'database',
          serverId: lp?.serverId ?? null,
          lastDisconnect: r['last_disconnect'], playtimeRaw: toStrictInt(r['tiempo_acumulado']),
          mafias: midx.get(id) ?? [],
          steam64: normalizeIdentifier(r['steam'], 'steam64')?.value ?? normalizeIdentifier(r['steam_id'], 'steam64')?.value ?? null,
          discordId: normalizeIdentifier(r['discord_id'], 'discord')?.value ?? null,
        };
      }),
      total, page, pageSize, liveAvailable: Boolean(live),
    };
  });

  app.get('/online', { config: { permission: 'players.online' }, schema: { tags: ['players'], summary: 'Jugadores conectados (tiempo real vía bridge)' } }, async () => {
    const live = await getLivePlayers(ctx);
    if (!live) {
      const dbOnline = await query<{ identifier: string; firstname: string | null; lastname: string | null; job: string | null; last_server_id: number | null }>(ctx.db.fivem,
        'SELECT identifier, firstname, lastname, job, last_server_id FROM users WHERE online = 1 ORDER BY firstname LIMIT 500');
      return { source: 'database' as const, bridgeConnected: false, players: dbOnline.map((p) => ({ identifier: p.identifier, name: [p.firstname, p.lastname].filter(Boolean).join(' '), job: p.job, serverId: null, health: null, armor: null, ping: null, staffOnDuty: false })) };
    }
    const ids = live.map((p) => p.identifier);
    const chars = ids.length ? await queryList<{ identifier: string; firstname: string | null; lastname: string | null }>(ctx.db.fivem, 'SELECT identifier, firstname, lastname FROM users WHERE identifier IN (?)', [ids]) : [];
    const names = new Map(chars.map((c) => [c.identifier, [c.firstname, c.lastname].filter(Boolean).join(' ')]));
    return {
      source: 'bridge' as const, bridgeConnected: true,
      players: live.map((p) => ({ identifier: p.identifier, name: names.get(p.identifier) || p.name, fivemName: p.name, job: p.job, jobGrade: p.jobGrade, serverId: p.serverId, health: p.health, maxHealth: p.maxHealth, armor: p.armor, ping: p.ping, isDead: p.isDead, staffOnDuty: p.staffOnDuty, connectedAt: p.connectedAt })),
    };
  });

  app.get('/:identifier', { config: { permission: 'players.view' }, schema: { tags: ['players'], summary: 'Ficha general del jugador', params: identifierParam } }, async (req) => {
    const id = req.params.identifier.toLowerCase();
    const u = await queryOne<Record<string, unknown>>(ctx.db.fivem,
      `SELECT identifier, firstname, lastname, dateofbirth, sex, height, job, job_grade, job2, job2_grade, \`group\`, accounts, status, metadata, armor, is_dead,
              steam, steam_id, discord, discord_id, online, last_server_id, last_disconnect, tiempo_acumulado, kills, deaths, jail_time, jail_reason,
              mugshot_url, LEFT(avatar, 300) AS avatar_head, admin, phone_number
         FROM users WHERE identifier = ?`, [id]);
    if (!u) throw notFound('Jugador no encontrado.');
    const live = await getLivePlayer(ctx, id);
    const liveAvailable = (await getLivePlayers(ctx)) !== null;
    const jobs = new Map((await loadJobCatalog(ctx)).map((j) => [j.name, j]));
    const gradeLabels = await query<{ job_name: string; grade: number; label: string }>(ctx.db.fivem,
      'SELECT job_name, grade, MAX(label) AS label FROM job_grades WHERE (job_name = ? AND grade = ?) OR (job_name = ? AND grade = ?) GROUP BY job_name, grade',
      [String(u['job']), toStrictInt(u['job_grade']) ?? -1, String(u['job2']), toStrictInt(u['job2_grade']) ?? -1]);
    const gl = (job: unknown, grade: unknown) => gradeLabels.find((g) => g.job_name === job && Number(g.grade) === toStrictInt(grade))?.label ?? null;
    const lastState = await queryOne<Record<string, unknown>>(ctx.db.intranet, 'SELECT * FROM intranet_player_last_state WHERE identifier = ?', [id]);
    const hud = await queryOne<{ stress: number | null }>(ctx.db.fivem, 'SELECT stress FROM codem_hud_data WHERE identifier = ?', [id]).catch(() => null);
    const status = parseEsxStatus(u['status']);
    const mafias = mafiaIndex(await loadMafias(ctx)).get(id) ?? [];
    const staffLink = await queryOne<{ user_id: number; display_name: string }>(ctx.db.intranet,
      "SELECT l.user_id, iu.display_name FROM intranet_identity_links l JOIN intranet_users iu ON iu.id = l.user_id WHERE l.type = 'license' AND l.value = ?", [id]);
    const meta = safeJsonParse<unknown>(u['metadata']);

    const steamRaw = u['steam'];
    const avatarHead = typeof u['avatar_head'] === 'string' ? u['avatar_head'] : '';
    return {
      identifier: id,
      name: [u['firstname'], u['lastname']].filter(Boolean).join(' ') || null,
      firstname: u['firstname'], lastname: u['lastname'], dateOfBirth: u['dateofbirth'], sex: u['sex'], height: u['height'], phone: u['phone_number'],
      avatar: typeof u['mugshot_url'] === 'string' && /^https:\/\//.test(u['mugshot_url']) ? u['mugshot_url'] : /^https:\/\//.test(avatarHead) ? avatarHead : null,
      fivemName: live?.name ?? null,
      job: { name: u['job'], label: jobs.get(String(u['job']))?.label ?? u['job'], grade: toStrictInt(u['job_grade']), gradeLabel: gl(u['job'], u['job_grade']), isMaxGrade: jobs.get(String(u['job']))?.maxGrade === toStrictInt(u['job_grade']) },
      job2: { name: u['job2'], label: jobs.get(String(u['job2']))?.label ?? u['job2'], grade: toStrictInt(u['job2_grade']), gradeLabel: gl(u['job2'], u['job2_grade']), isMaxGrade: jobs.get(String(u['job2']))?.maxGrade === toStrictInt(u['job2_grade']) },
      group: u['group'], inGameAdminLevel: toStrictInt(u['admin']),
      mafias,
      staffAccount: staffLink ? { userId: Number(staffLink.user_id), displayName: staffLink.display_name } : null,
      connection: {
        online: live ? true : liveAvailable ? false : Number(u['online']) === 1,
        source: liveAvailable ? 'bridge' : 'database',
        serverId: live?.serverId ?? null,
        lastServerIdDb: toStrictInt(u['last_server_id']),
        lastDisconnect: u['last_disconnect'], playtimeRaw: toStrictInt(u['tiempo_acumulado']), ping: live?.ping ?? null,
      },
      state: {
        live: live ? { health: live.health, maxHealth: live.maxHealth, armor: live.armor, isDead: live.isDead, updatedAt: live.updatedAt } : null,
        lastRecorded: lastState ? { health: lastState['health'], maxHealth: lastState['max_health'], armor: lastState['armor'], hunger: lastState['hunger'], thirst: lastState['thirst'], stress: lastState['stress'], isDead: lastState['is_dead'] === null ? null : Number(lastState['is_dead']) === 1, recordedAt: lastState['recorded_at'] } : null,
        persisted: {
          armor: toStrictInt(u['armor']), isDead: Number(u['is_dead']) === 1,
          hunger: status.find((s) => s.name === 'hunger')?.percent ?? null, thirst: status.find((s) => s.name === 'thirst')?.percent ?? null,
          stress: status.find((s) => s.name === 'stress')?.percent ?? (hud?.stress !== null && hud?.stress !== undefined ? Number(hud.stress) : null),
          stressSource: status.some((s) => s.name === 'stress') ? 'esx_status' : hud ? 'codem_hud_data' : null,
          metadataValid: meta.ok,
        },
      },
      stats: { kills: toStrictInt(u['kills']), deaths: toStrictInt(u['deaths']), jailTime: toStrictInt(u['jail_time']), jailReason: u['jail_reason'] },
      identifierWarnings: [
        ...(detectColumnMismatch(steamRaw, 'steam64') ? [`La columna users.steam contiene un valor de tipo "${detectColumnMismatch(steamRaw, 'steam64')}", no un SteamID64.`] : []),
      ],
    };
  });

  app.get('/:identifier/identifiers', { config: { permission: 'players.view_identifiers' }, schema: { tags: ['players'], params: identifierParam } }, async (req) => {
    const id = req.params.identifier.toLowerCase();
    const u = await queryOne<{ steam: string | null; steam_id: string | null; discord: string | null; discord_id: string | null }>(ctx.db.fivem,
      'SELECT steam, steam_id, discord, discord_id FROM users WHERE identifier = ?', [id]);
    if (!u) throw notFound('Jugador no encontrado.');
    await auditSensitiveRead(req, 'players', 'player_identifiers', id);
    const live = await getLivePlayer(ctx, id);
    const entries = [
      { type: 'license', value: id, source: 'users.identifier', verified: true },
      ...[['steam', 'steam64'], ['steam_id', 'steam64'], ['discord', 'discord'], ['discord_id', 'discord']].map(([col, type]) => {
        const raw = u[col as keyof typeof u];
        const n = normalizeIdentifier(raw, type as 'steam64' | 'discord');
        return { type, value: n?.value ?? null, raw: raw ?? null, source: `users.${col}`, verified: false, mismatch: raw && !n ? detectColumnMismatch(raw, type as 'steam64') : null };
      }).filter((e) => e.raw !== null),
      ...(live ? live.identifiers.map((i) => ({ type: i.type, value: i.value, source: 'FiveM (en vivo)', verified: true })) : []),
    ];
    return { entries };
  });

  app.get('/:identifier/inventory', { config: { permission: 'players.view_inventory' }, schema: { tags: ['players'], params: identifierParam } }, async (req) => {
    const id = req.params.identifier.toLowerCase();
    const u = await queryOne<{ inventory: string | null; loadout: string | null }>(ctx.db.fivem, 'SELECT inventory, loadout FROM users WHERE identifier = ?', [id]);
    if (!u) throw notFound('Jugador no encontrado.');
    const inv = parseOxInventory(u.inventory);
    const legacyLoadout = safeJsonParse<unknown[]>(u.loadout);
    const catalog = await loadItemCatalog(ctx, inv.items.map((i) => i.name));
    return {
      system: 'ox_inventory',
      source: 'users.inventory',
      valid: inv.valid,
      items: inv.items.map((i) => ({ ...i, def: catalog.get(i.name.toLowerCase()) ?? null })),
      weapons: extractWeapons(inv.items),
      legacyLoadout: { source: 'users.loadout (ESX legacy, no utilizado por ox_inventory)', count: legacyLoadout.ok && Array.isArray(legacyLoadout.value) ? legacyLoadout.value.length : 0 },
      imageBaseUrl: ctx.cfg.ITEM_IMAGE_BASE_URL || null,
    };
  });

  app.get('/:identifier/economy', { config: { permission: 'players.view_economy' }, schema: { tags: ['players'], params: identifierParam } }, async (req) => {
    const id = req.params.identifier.toLowerCase();
    const u = await queryOne<{ accounts: string | null }>(ctx.db.fivem, 'SELECT accounts FROM users WHERE identifier = ?', [id]);
    if (!u) throw notFound('Jugador no encontrado.');
    const bills = await query(ctx.db.fivem, 'SELECT id, sender, target_type, target, label, amount FROM billing WHERE identifier = ? ORDER BY id DESC LIMIT 100', [id]);
    const movements = await query(ctx.db.fivem, 'SELECT type, amount, balance, `time` FROM banking WHERE identifier = ? ORDER BY `time` DESC LIMIT 100', [id]);
    const vip = await query(ctx.db.fivem, `SELECT 'tropi_vip' AS source, type_vip, vipcoins, bank, armoryvip, vehicleshopvip, inventoryLimit, expiration, whenused FROM tropi_vip WHERE identifier IN (?, ?)
      UNION ALL SELECT 'nord_vip', type_vip, vipcoins, bank, armoryvip, vehicleshopvip, inventoryLimit, expiration, whenused FROM nord_vip WHERE identifier IN (?, ?)`, [id, `license:${id}`, id, `license:${id}`]);
    const vipLevel = await queryOne(ctx.db.fivem, 'SELECT viplevel, vip_duration FROM vip_players WHERE identifier IN (?, ?)', [id, `license:${id}`]);
    const accounts = parseEsxAccounts(u.accounts);
    return {
      accounts,
      pendingBills: { count: bills.length, total: bills.reduce((s, b) => s + Number((b as { amount: number }).amount ?? 0), 0), items: bills },
      movements: movements.map((m) => ({ ...m, time: m['time'] ? new Date(Number(m['time'])).toISOString() : null })),
      vip, vipLevel,
    };
  });

  app.get('/:identifier/history', { config: { permission: 'players.view_history' }, schema: { tags: ['players'], params: identifierParam } }, async (req) => {
    const id = req.params.identifier.toLowerCase();
    const u = await queryOne<{ warns: string; jail_time: number; jail_reason: string | null; steam: string | null; discord_id: string | null }>(ctx.db.fivem,
      'SELECT warns, jail_time, jail_reason, steam, discord_id FROM users WHERE identifier = ?', [id]);
    if (!u) throw notFound('Jugador no encontrado.');
    const { listSanctionsForPlayer } = await import('../lib/sanctions.js');
    const sanctions = await listSanctionsForPlayer(ctx, { license: id, steam64: normalizeIdentifier(u.steam, 'steam64')?.value ?? null, discord: normalizeIdentifier(u.discord_id, 'discord')?.value ?? null });
    const discord = normalizeIdentifier(u.discord_id, 'discord')?.value;
    const ticketsTable = await hasFivemTable(ctx, 'tickets');
    const tickets = discord && ticketsTable ? await query(ctx.db.fivem, 'SELECT ticket_id, category, status, claimed_by, created_at, closed_at FROM tickets WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', [discord]) : [];
    const cases = await query(ctx.db.intranet, 'SELECT id, title, status, created_at FROM intranet_cases WHERE subject_identifier = ? ORDER BY created_at DESC', [id]);
    const actions = await query(ctx.db.intranet,
      `SELECT a.id, a.type, a.status, a.reason, a.created_at, iu.display_name AS requested_by FROM intranet_action_queue a
        LEFT JOIN intranet_users iu ON iu.id = a.requested_by WHERE a.target_identifier = ? ORDER BY a.created_at DESC LIMIT 50`, [id]);
    return {
      sanctions,
      warnsInUsers: parseWarns(u.warns),
      jail: { time: u.jail_time, reason: u.jail_reason },
      tickets, cases, staffInterventions: actions,
      ticketsNote: !ticketsTable ? 'La tabla «tickets» no existe en la base de datos de FiveM.' : discord ? null : 'El jugador no tiene Discord ID registrado: no es posible relacionar tickets de forma verificada.',
    };
  });

  app.get('/:identifier/assets', { config: { permission: 'players.view' }, schema: { tags: ['players'], params: identifierParam } }, async (req) => {
    const id = req.params.identifier.toLowerCase();
    const vehicles = await query(ctx.db.fivem, 'SELECT plate, type, job, `stored`, impound, parking, JSON_VALUE(vehicle, \'$.model\') AS model_hash FROM owned_vehicles WHERE owner = ? ORDER BY plate', [id]);
    const houses = await query(ctx.db.fivem, 'SELECT id, house, keyholders, rented, rentPrice, purchasable FROM player_houses WHERE owner = ? OR citizenid = ?', [id, id]);
    const props = await query(ctx.db.fivem, 'SELECT id, name, price, rented FROM owned_properties WHERE owner = ?', [id]);
    return { vehicles, houses: houses.map((h) => ({ ...h, keyholders: parseJsonOr<unknown[]>(h['keyholders'], [], Array.isArray) })), properties: props };
  });

  app.get('/:identifier/connections', { config: { permission: 'connections.view' }, schema: { tags: ['players'], params: identifierParam } }, async (req) => {
    const id = req.params.identifier.toLowerCase();
    const rows = await query(ctx.db.intranet,
      `SELECT id, server_id, player_name, connected_at, disconnected_at, disconnect_reason, ip_masked, country,
              TIMESTAMPDIFF(SECOND, connected_at, COALESCE(disconnected_at, UTC_TIMESTAMP(3))) AS duration_seconds
         FROM intranet_fivem_sessions WHERE identifier = ? ORDER BY connected_at DESC LIMIT 100`, [id]);
    return { sessions: rows };
  });
};

export default playersRoutes;
