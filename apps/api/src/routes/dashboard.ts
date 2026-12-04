import { query, queryOne } from '@intranet/database';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { getLivePlayers, getServerStatus } from '../lib/live.js';
import { loadJobSettings, loadMafias } from '../lib/org.js';
import { rangeQuery, resolveRange } from '../lib/range.js';
import { unifiedSanctionsSql } from '../lib/sanctions.js';
import { listStaff } from '../lib/staff-directory.js';
import { hasFivemTable } from '../lib/schema.js';

const num = (v: unknown) => Number(v ?? 0);

/**
 * Dashboard con datos reales. Cuando un dato no tiene fuente (p.ej. FiveM desconectado o
 * `users` sin fecha de alta) se devuelve `null` con su motivo: nunca se inventan cifras.
 */
const dashboardRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  app.get('/summary', { config: { permission: 'dashboard.view' }, schema: { tags: ['dashboard'] } }, async () => {
    const [status, live, staff, jobSettings, mafias] = await Promise.all([
      getServerStatus(ctx), getLivePlayers(ctx), listStaff(ctx), loadJobSettings(ctx), loadMafias(ctx),
    ]);
    const [players, vehicles, houses, ownedProps, tickets, sanctionCounts, conn24, firstSeen7, onDuty, staffLinks, maxSlots] = await Promise.all([
      queryOne<{ c: number }>(ctx.db.fivem, 'SELECT COUNT(*) AS c FROM users'),
      queryOne<{ c: number }>(ctx.db.fivem, 'SELECT COUNT(*) AS c FROM owned_vehicles'),
      queryOne<{ c: number }>(ctx.db.fivem, 'SELECT COUNT(DISTINCT house) AS c FROM player_houses'),
      queryOne<{ c: number }>(ctx.db.fivem, 'SELECT COUNT(*) AS c FROM owned_properties'),
      (await hasFivemTable(ctx, 'tickets')) ? queryOne<{ c: number }>(ctx.db.fivem, "SELECT COUNT(*) AS c FROM tickets WHERE status NOT IN ('closed','resolved')") : Promise.resolve(null),
      query<{ type: string; c: number }>(ctx.db.fivem, `SELECT IF(type = 'ban', 'ban', 'other') AS type, COUNT(*) AS c FROM (${await unifiedSanctionsSql(ctx)}) u WHERE u.status = 'active' GROUP BY IF(type = 'ban', 'ban', 'other')`),
      queryOne<{ c: number; total: number }>(ctx.db.intranet, 'SELECT COUNT(DISTINCT identifier) AS c, COUNT(*) AS total FROM intranet_fivem_sessions WHERE connected_at > DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 DAY)'),
      queryOne<{ c: number; tracked: number }>(ctx.db.intranet, `SELECT SUM(first_seen > DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 7 DAY)) AS c, COUNT(*) AS tracked
         FROM (SELECT identifier, MIN(connected_at) AS first_seen FROM intranet_fivem_sessions GROUP BY identifier) t`),
      queryOne<{ c: number }>(ctx.db.intranet, 'SELECT COUNT(DISTINCT user_id) AS c FROM intranet_duty_sessions WHERE ended_at IS NULL'),
      query<{ value: string }>(ctx.db.intranet, "SELECT value FROM intranet_identity_links WHERE type = 'license'"),
      queryOne<{ value: string }>(ctx.db.intranet, "SELECT value FROM intranet_settings WHERE `key` = 'players.max_slots'"),
    ]);
    const staffLicenses = new Set(staffLinks.map((s) => s.value));
    const bridgeTracked = num(firstSeen7?.tracked) > 0;
    const organizations = [...jobSettings.values()].filter((j) => j.isOrganization && !j.offDutyOf);
    return {
      players: {
        registered: num(players?.c),
        online: live ? live.length : null,
        maxPlayers: status.maxPlayers || num(maxSlots?.value) || null,
        connections24h: bridgeTracked ? num(conn24?.c) : null,
        new7d: bridgeTracked ? num(firstSeen7?.c) : null,
        newPlayersNote: 'La tabla users no tiene fecha de alta: "nuevos" se calcula desde la primera conexión registrada por el bridge.',
      },
      staff: {
        total: staff.filter((s) => s.status === 'active' && s.grade > 0).length,
        online: live ? live.filter((p) => staffLicenses.has(p.identifier)).length : null,
        onDuty: num(onDuty?.c),
      },
      tickets: { pending: tickets ? num(tickets.c) : null, reason: tickets ? null : 'La tabla «tickets» no existe en la base de datos de FiveM.' },
      sanctions: { active: num(sanctionCounts.find((s) => s.type === 'other')?.c), activeBans: num(sanctionCounts.find((s) => s.type === 'ban')?.c) },
      organizations: {
        factions: organizations.filter((o) => o.category !== 'criminal' && o.category !== 'business').length,
        businesses: organizations.filter((o) => o.category === 'business').length,
        unclassifiedJobs: jobSettings.size === 0,
        mafias: mafias.length,
      },
      assets: { vehicles: num(vehicles?.c), properties: num(houses?.c) + num(ownedProps?.c) },
      services: { fivem: status },
    };
  });

  app.get('/charts', { config: { permission: 'dashboard.view' }, schema: { tags: ['dashboard'], querystring: rangeQuery } }, async (req) => {
    const { from, to, bucket } = resolveRange(req.query);
    const fmt = bucket === 'hour' ? '%Y-%m-%dT%H:00:00Z' : '%Y-%m-%dT00:00:00Z';
    const [playersSeries, byHour, growth, sanctions, team] = await Promise.all([
      query(ctx.db.intranet, `SELECT DATE_FORMAT(sampled_at, '${fmt}') AS t, ROUND(AVG(players), 1) AS avg, MAX(players) AS max, ROUND(AVG(staff_online), 1) AS staff
         FROM intranet_server_samples WHERE sampled_at BETWEEN ? AND ? GROUP BY t ORDER BY t`, [from, to]),
      query(ctx.db.intranet, `SELECT HOUR(CONVERT_TZ(sampled_at, '+00:00', '-03:00')) AS hour, ROUND(AVG(players), 1) AS avg
         FROM intranet_server_samples WHERE sampled_at BETWEEN ? AND ? AND online = 1 GROUP BY hour ORDER BY hour`, [from, to]),
      query(ctx.db.intranet, `SELECT DATE_FORMAT(first_seen, '%Y-%m-%d') AS day, COUNT(*) AS count FROM
         (SELECT identifier, MIN(connected_at) AS first_seen FROM intranet_fivem_sessions GROUP BY identifier) t
         WHERE first_seen BETWEEN ? AND ? GROUP BY day ORDER BY day`, [from, to]),
      query(ctx.db.fivem, `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, type, COUNT(*) AS count FROM (${await unifiedSanctionsSql(ctx)}) u
         WHERE created_at BETWEEN ? AND ? GROUP BY day, type ORDER BY day`, [from, to]),
      query(ctx.db.intranet, `SELECT u.display_name AS name, ROUND(SUM(TIMESTAMPDIFF(SECOND, GREATEST(d.started_at, ?), LEAST(COALESCE(d.ended_at, UTC_TIMESTAMP(3)), ?))) / 3600, 1) AS hours
         FROM intranet_duty_sessions d JOIN intranet_users u ON u.id = d.user_id
         WHERE d.started_at < ? AND COALESCE(d.ended_at, UTC_TIMESTAMP(3)) > ? GROUP BY u.id ORDER BY hours DESC LIMIT 10`, [from, to, to, from]),
    ]);
    return { from, to, bucket, playersSeries, byHour, growth, sanctions, team, displayTimezoneOffset: '-03:00' };
  });

  app.get('/activity', { config: { permission: 'activity.view' }, schema: { tags: ['dashboard'] } }, async () => {
    return query(ctx.db.intranet, `SELECT uuid, actor_label, action, module, entity_type, entity_id, status, created_at
      FROM intranet_audit_logs ORDER BY id DESC LIMIT 30`);
  });
};

export default dashboardRoutes;
