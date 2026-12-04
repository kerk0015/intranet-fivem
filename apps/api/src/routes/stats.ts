import { query, queryList } from '@intranet/database';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getLivePlayers } from '../lib/live.js';
import { computePlaytime, type SessionRow } from '../lib/playtime.js';
import { rangeQuery, resolveRange } from '../lib/range.js';
import { hasFivemTable } from '../lib/schema.js';

const MAX_ROWS = 300_000;

/**
 * Tiempo de juego real (sesiones registradas por el bridge en intranet_fivem_sessions).
 * Solo existen datos desde que el bridge está instalado: antes de eso no hay fuente y no se estima nada.
 */
const statsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  app.get('/playtime', {
    config: { permission: 'stats.view' },
    schema: {
      tags: ['stats'],
      querystring: rangeQuery.extend({
        scope: z.enum(['staff', 'players']).default('players'),
        q: z.string().trim().max(60).optional(),
        page: z.coerce.number().int().min(1).max(10000).default(1),
        pageSize: z.coerce.number().int().min(5).max(100).default(25),
      }),
    },
  }, async (req) => {
    const { from, to } = resolveRange(req.query);
    const { scope, q, page, pageSize } = req.query;

    // Staff IC = users.admin / users.temp_admin > 0 (bm_lib) + cuentas de la intranet con licencia vinculada.
    let staffIds: string[] | null = null;
    const staffLevel = new Map<string, number>();
    if (scope === 'staff') {
      const set = new Set<string>();
      if (await hasFivemTable(ctx, 'users')) {
        const rows = await query<{ identifier: string; lvl: number }>(ctx.db.fivem,
          'SELECT identifier, GREATEST(COALESCE(admin,0), COALESCE(temp_admin,0)) AS lvl FROM users WHERE admin > 0 OR temp_admin > 0 LIMIT 5000');
        for (const r of rows) { set.add(r.identifier); staffLevel.set(r.identifier, Number(r.lvl)); }
      }
      const linked = await query<{ value: string }>(ctx.db.intranet,
        "SELECT l.value FROM intranet_identity_links l JOIN intranet_users u ON u.id = l.user_id WHERE l.type = 'license' AND u.status = 'active'");
      for (const r of linked) set.add(r.value);
      staffIds = [...set];
      if (!staffIds.length) return { from, to, scope, items: [], total: 0, page, pageSize, totals: { seconds: 0, players: 0, sessions: 0, unclosed: 0, unexpected: 0 }, coverageFrom: null, truncated: false };
    }

    const where = 'connected_at < ? AND (disconnected_at IS NULL OR disconnected_at > ?)';
    const rows = staffIds
      ? await queryList<SessionRow & { player_name: string }>(ctx.db.intranet,
        `SELECT identifier, player_name, connected_at, disconnected_at, disconnect_reason FROM intranet_fivem_sessions WHERE ${where} AND identifier IN (?) LIMIT ${MAX_ROWS + 1}`, [to, from, staffIds])
      : await query<SessionRow & { player_name: string }>(ctx.db.intranet,
        `SELECT identifier, player_name, connected_at, disconnected_at, disconnect_reason FROM intranet_fivem_sessions WHERE ${where} LIMIT ${MAX_ROWS + 1}`, [to, from]);
    const truncated = rows.length > MAX_ROWS;
    const live = await getLivePlayers(ctx);
    const online = new Set((live ?? []).map((p) => p.identifier));
    const summary = computePlaytime(rows.slice(0, MAX_ROWS).map((r) => ({ ...r, connected_at: new Date(r.connected_at), disconnected_at: r.disconnected_at ? new Date(r.disconnected_at) : null })), from, to, online);

    const lastName = new Map<string, string>();
    for (const r of rows) lastName.set(r.identifier, r.player_name);
    let list = [...summary.values()].map((s) => ({ ...s, playerName: lastName.get(s.identifier) ?? null, characterName: null as string | null, staffLevel: staffLevel.get(s.identifier) ?? null }));
    if (staffIds) {
      // Miembros del Staff sin sesiones en el período: se listan con 0 (es un dato real: no se conectaron).
      for (const id of staffIds) if (!summary.has(id) && staffLevel.has(id)) list.push({ identifier: id, seconds: 0, sessions: 0, unclosed: 0, unexpected: 0, lastSeen: null, online: false, playerName: null, characterName: null, staffLevel: staffLevel.get(id) ?? null });
    }
    list.sort((a, b) => b.seconds - a.seconds);

    // Nombres de personaje para la página visible (consulta acotada).
    if (await hasFivemTable(ctx, 'users')) {
      const ids = list.map((l) => l.identifier);
      const names = new Map<string, string>();
      for (let i = 0; i < ids.length; i += 1000) {
        const chunk = ids.slice(i, i + 1000);
        if (!chunk.length) break;
        const rs = await queryList<{ identifier: string; firstname: string | null; lastname: string | null }>(ctx.db.fivem, 'SELECT identifier, firstname, lastname FROM users WHERE identifier IN (?)', [chunk]);
        for (const r of rs) names.set(r.identifier, [r.firstname, r.lastname].filter(Boolean).join(' '));
      }
      list = list.map((l) => ({ ...l, characterName: names.get(l.identifier) || null }));
    }
    if (q) {
      const needle = q.toLowerCase();
      list = list.filter((l) => l.identifier.includes(needle) || l.playerName?.toLowerCase().includes(needle) || l.characterName?.toLowerCase().includes(needle));
    }
    const totals = list.reduce((t, l) => ({ seconds: t.seconds + l.seconds, players: t.players + (l.seconds > 0 ? 1 : 0), sessions: t.sessions + l.sessions, unclosed: t.unclosed + l.unclosed, unexpected: t.unexpected + l.unexpected }),
      { seconds: 0, players: 0, sessions: 0, unclosed: 0, unexpected: 0 });
    const coverage = await query<{ first: Date | null }>(ctx.db.intranet, 'SELECT MIN(connected_at) AS first FROM intranet_fivem_sessions');
    return {
      from, to, scope, totals, truncated, coverageFrom: coverage[0]?.first ?? null, liveAvailable: live !== null,
      items: list.slice((page - 1) * pageSize, page * pageSize), total: list.length, page, pageSize,
    };
  });
};

export default statsRoutes;
