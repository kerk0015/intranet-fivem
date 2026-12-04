import { randomUUID } from 'node:crypto';
import { execute, likeEscape, query, queryOne, transaction } from '@intranet/database';
import { VIP_CODE_STATUSES, VIP_REDEMPTION_STATUSES, asJson, paginationQuery, vipGenerateSchema } from '@intranet/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { DISCORD_COLORS, queueDiscord } from '../lib/discord.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { audit } from '../lib/http.js';
import { generateVipCode, hashVipCode, vipCodeHint } from '../lib/vip.js';

const reason = z.string().trim().min(5, 'El motivo debe tener al menos 5 caracteres').max(500);
const toSql = (iso: string | null | undefined) => (iso ? new Date(iso).toISOString().slice(0, 23).replace('T', ' ') : null);

/**
 * Códigos VIP: generación (los códigos en claro se muestran UNA sola vez), listado, cambios de estado,
 * historial de canjes y resolución manual de canjes interrumpidos.
 */
const vipCodesRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  app.get('/', {
    config: { permission: 'vip_codes.view' },
    schema: { tags: ['vip'], querystring: paginationQuery.extend({ status: z.enum([...VIP_CODE_STATUSES, 'expired', 'exhausted']).optional(), category: z.string().max(40).optional(), batch: z.string().uuid().optional() }) },
  }, async (req) => {
    const { page, pageSize, q, status, category, batch } = req.query;
    const where: string[] = []; const args: (string | number)[] = [];
    if (status === 'expired') where.push("c.status = 'active' AND c.expires_at IS NOT NULL AND c.expires_at <= UTC_TIMESTAMP(3)");
    else if (status === 'exhausted') where.push("c.status = 'active' AND c.uses >= c.max_uses");
    else if (status) { where.push('c.status = ?'); args.push(status); }
    if (category) { where.push('c.category = ?'); args.push(category); }
    if (batch) { where.push('c.batch_id = ?'); args.push(batch); }
    if (q) { where.push('(c.code_hint LIKE ? OR c.note LIKE ? OR c.category LIKE ?)'); const l = `%${likeEscape(q.toUpperCase().replace(/[^A-Z0-9 _-]/g, ''))}%`; args.push(l, `%${likeEscape(q)}%`, `%${likeEscape(q)}%`); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = await queryOne<{ n: number }>(ctx.db.intranet, `SELECT COUNT(*) AS n FROM intranet_vip_codes c ${w}`, args);
    const items = await query(ctx.db.intranet,
      `SELECT c.id, c.code_hint, c.batch_id, c.category, c.reward, c.max_uses, c.uses, c.per_player_limit, c.starts_at, c.expires_at, c.status, c.note,
              c.created_at, c.status_reason, a.display_name AS created_by, b.display_name AS status_changed_by,
              (c.expires_at IS NOT NULL AND c.expires_at <= UTC_TIMESTAMP(3)) AS is_expired,
              (SELECT COUNT(*) FROM intranet_vip_redemptions r WHERE r.code_id = c.id AND r.status = 'uncertain') AS uncertain
         FROM intranet_vip_codes c LEFT JOIN intranet_users a ON a.id = c.created_by LEFT JOIN intranet_users b ON b.id = c.status_changed_by
         ${w} ORDER BY c.created_at DESC, c.id DESC LIMIT ? OFFSET ?`, [...args, pageSize, (page - 1) * pageSize]);
    const categories = await query<{ category: string }>(ctx.db.intranet, 'SELECT DISTINCT category FROM intranet_vip_codes ORDER BY category');
    return {
      items: items.map((r) => ({ ...r, reward: asJson(r.reward), is_expired: !!Number(r.is_expired), uncertain: Number(r.uncertain) })),
      total: Number(total?.n ?? 0), page, pageSize, categories: categories.map((c) => c.category),
    };
  });

  app.post('/', {
    config: { permission: 'vip_codes.manage', rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { tags: ['vip'], summary: 'Genera códigos (se devuelven en claro una única vez)', body: vipGenerateSchema },
  }, async (req) => {
    const b = req.body;
    if (b.expiresAt && new Date(b.expiresAt) <= new Date()) throw badRequest('La fecha de expiración ya pasó.');
    const batchId = randomUUID();
    const codes: string[] = [];
    await transaction(ctx.db.intranet, async (conn) => {
      for (let i = 0; i < b.count; i++) {
        // Colisión prácticamente imposible (60 bits), pero el índice único lo garantiza: se reintenta.
        for (let attempt = 0; attempt < 5; attempt++) {
          const code = generateVipCode();
          const [res] = await conn.query(
            `INSERT IGNORE INTO intranet_vip_codes (code_hash, code_hint, batch_id, category, reward, max_uses, per_player_limit, starts_at, expires_at, note, created_by)
             VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
            [hashVipCode(ctx, code), vipCodeHint(code), batchId, b.category, JSON.stringify(b.reward), b.maxUses, b.perPlayerLimit, toSql(b.startsAt), toSql(b.expiresAt), b.note ?? null, req.principal!.userId]);
          if ((res as { affectedRows: number }).affectedRows === 1) { codes.push(code); break; }
        }
      }
      if (codes.length !== b.count) throw conflict('No se pudieron generar códigos únicos. Reintenta.');
    });
    // La auditoría nunca guarda los códigos en claro: solo pistas.
    await audit(req, { action: 'vip.codes_generated', module: 'vip', entityType: 'vip_batch', entityId: batchId, reason: b.reason,
      after: { count: b.count, category: b.category, reward: b.reward, maxUses: b.maxUses, perPlayerLimit: b.perPlayerLimit, startsAt: b.startsAt ?? null, expiresAt: b.expiresAt ?? null, hints: codes.map(vipCodeHint) } });
    await queueDiscord(ctx, 'vip', `vip:batch:${batchId}`, {
      title: `Códigos VIP generados (${b.count})`, color: DISCORD_COLORS.info,
      fields: [
        { name: 'Categoría', value: b.category, inline: true }, { name: 'Usos', value: `${b.maxUses} (máx. ${b.perPlayerLimit}/jugador)`, inline: true },
        { name: 'Generados por', value: req.principal!.displayName, inline: true }, { name: 'Motivo', value: b.reason },
      ],
    });
    return { batchId, codes };
  });

  const idParams = z.object({ id: z.coerce.number().int().positive() });

  app.post('/:id/status', {
    config: { permission: 'vip_codes.manage' },
    schema: { tags: ['vip'], params: idParams, body: z.object({ status: z.enum(VIP_CODE_STATUSES), reason }) },
  }, async (req) => {
    const c = await queryOne<{ id: number; status: string; code_hint: string }>(ctx.db.intranet, 'SELECT id, status, code_hint FROM intranet_vip_codes WHERE id = ?', [req.params.id]);
    if (!c) throw notFound('Código no encontrado.');
    if (c.status === 'revoked') throw conflict('Un código revocado no puede reactivarse.');
    if (c.status === req.body.status) throw conflict('El código ya tiene ese estado.');
    const upd = await execute(ctx.db.intranet,
      "UPDATE intranet_vip_codes SET status = ?, status_changed_by = ?, status_reason = ? WHERE id = ? AND status = ? AND status <> 'revoked'",
      [req.body.status, req.principal!.userId, req.body.reason, c.id, c.status]);
    if (!upd.affectedRows) throw conflict('El código cambió mientras tanto. Recarga la página.');
    await audit(req, { action: `vip.code_${req.body.status}`, module: 'vip', entityType: 'vip_code', entityId: String(c.id), reason: req.body.reason, before: { status: c.status }, after: { status: req.body.status } });
    return { ok: true };
  });

  app.post('/batch/:batchId/status', {
    config: { permission: 'vip_codes.manage' },
    schema: { tags: ['vip'], params: z.object({ batchId: z.string().uuid() }), body: z.object({ status: z.enum(['disabled', 'revoked', 'active']), reason }) },
  }, async (req) => {
    const upd = await execute(ctx.db.intranet,
      "UPDATE intranet_vip_codes SET status = ?, status_changed_by = ?, status_reason = ? WHERE batch_id = ? AND status <> 'revoked' AND status <> ?",
      [req.body.status, req.principal!.userId, req.body.reason, req.params.batchId, req.body.status]);
    await audit(req, { action: `vip.batch_${req.body.status}`, module: 'vip', entityType: 'vip_batch', entityId: req.params.batchId, reason: req.body.reason, after: { status: req.body.status, affected: upd.affectedRows } });
    return { ok: true, affected: upd.affectedRows };
  });

  app.get('/redemptions', {
    config: { permission: 'vip_codes.view' },
    schema: { tags: ['vip'], querystring: paginationQuery.extend({ status: z.enum(VIP_REDEMPTION_STATUSES).optional(), codeId: z.coerce.number().int().positive().optional(), identifier: z.string().regex(/^[a-f0-9]{40}$/).optional() }) },
  }, async (req) => {
    const { page, pageSize, q, status, codeId, identifier } = req.query;
    const where: string[] = []; const args: (string | number)[] = [];
    if (status) { where.push('r.status = ?'); args.push(status); }
    if (codeId) { where.push('r.code_id = ?'); args.push(codeId); }
    if (identifier) { where.push('r.identifier = ?'); args.push(identifier); }
    if (q) { where.push('(r.character_name LIKE ? OR c.code_hint LIKE ?)'); args.push(`%${likeEscape(q)}%`, `%${likeEscape(q.toUpperCase())}%`); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = await queryOne<{ n: number }>(ctx.db.intranet, `SELECT COUNT(*) AS n FROM intranet_vip_redemptions r JOIN intranet_vip_codes c ON c.id = r.code_id ${w}`, args);
    const items = await query(ctx.db.intranet,
      `SELECT r.id, r.code_id, c.code_hint, c.category, r.identifier, r.character_name, r.server_id, r.status, r.reward, r.result, r.error, r.created_at, r.finished_at
         FROM intranet_vip_redemptions r JOIN intranet_vip_codes c ON c.id = r.code_id ${w}
        ORDER BY r.created_at DESC LIMIT ? OFFSET ?`, [...args, pageSize, (page - 1) * pageSize]);
    return { items: items.map((r) => ({ ...r, reward: asJson(r.reward), result: asJson(r.result) })), total: Number(total?.n ?? 0), page, pageSize };
  });

  // Resolución manual de un canje interrumpido, tras verificar en el juego si la recompensa llegó.
  app.post('/redemptions/:id/resolve', {
    config: { permission: 'vip_codes.manage' },
    schema: { tags: ['vip'], params: z.object({ id: z.string().uuid() }), body: z.object({ outcome: z.enum(['completed', 'failed']), reason }) },
  }, async (req) => {
    const r = await transaction(ctx.db.intranet, async (conn) => {
      const [rows] = await conn.query('SELECT id, code_id, status FROM intranet_vip_redemptions WHERE id = ? FOR UPDATE', [req.params.id]);
      const red = (rows as { id: string; code_id: number; status: string }[])[0];
      if (!red) throw notFound('Canje no encontrado.');
      if (red.status !== 'uncertain') throw conflict('Solo se pueden resolver canjes en estado «interrumpido».');
      await conn.query('UPDATE intranet_vip_redemptions SET status = ?, error = CONCAT(COALESCE(error, \'\'), ?) WHERE id = ?',
        [req.body.outcome, ` · Resuelto manualmente por ${req.principal!.displayName}: ${req.body.reason}`.slice(0, 450), red.id]);
      if (req.body.outcome === 'failed') await conn.query('UPDATE intranet_vip_codes SET uses = uses - 1 WHERE id = ? AND uses > 0', [red.code_id]);
      return red;
    });
    await audit(req, { action: 'vip.redemption_resolved', module: 'vip', entityType: 'vip_code', entityId: String(r.code_id), reason: req.body.reason, before: { status: 'uncertain' }, after: { redemptionId: r.id, status: req.body.outcome } });
    return { ok: true };
  });
};

export default vipCodesRoutes;
