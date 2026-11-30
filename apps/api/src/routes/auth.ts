import { randomBytes } from 'node:crypto';
import {
  burnPasswordCheck, computeLockout, generateRecoveryCodes, generateTotpSecret, hashPassword, hashRecoveryCode,
  isLocked, sha256Hex, totpSecretToBase32, totpUri, verifyPassword, verifyTotp,
} from '@intranet/auth';
import { execute, query, queryOne } from '@intranet/database';
import { filterNavigation, gradeLabel, loginSchema, passwordSchema, totpCodeSchema } from '@intranet/shared';
import { Discord, generateState } from 'arctic';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import QRCode from 'qrcode';
import { z } from 'zod';
import { discordEnabled } from '../config.js';
import { writeAudit } from '../lib/audit.js';
import { logConnection } from '../lib/conn-log.js';
import { AppError, badRequest, forbidden, notFound, unauthorized } from '../lib/errors.js';
import { clientIp, ipInfo, userAgent } from '../lib/ip.js';
import { getUserRow, invalidatePrincipal, loadPrincipal, type IntranetUserRow } from '../lib/principal.js';
import { createSession, markSessionMfa, revokeAllSessions, revokeSession } from '../lib/session.js';
import { getNumberSetting } from '../lib/settings.js';
import { CSRF_COOKIE, clearSessionCookie, setSessionCookie } from '../plugins/security.js';

const GENERIC_LOGIN_ERROR = 'Usuario o contraseña incorrectos.';

const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;
  const cfg = ctx.cfg;
  const discord = discordEnabled(cfg) ? new Discord(cfg.DISCORD_CLIENT_ID!, cfg.DISCORD_CLIENT_SECRET!, cfg.DISCORD_REDIRECT_URI!) : null;

  const issueSession = async (reply: Parameters<typeof setSessionCookie>[0], user: IntranetUserRow, method: 'password' | 'discord', ip: ReturnType<typeof ipInfo>, ua: string | null) => {
    const ttl = await getNumberSetting(ctx, 'security.session_ttl_hours', cfg.SESSION_TTL_HOURS);
    const s = await createSession(ctx, { userId: user.id, method, mfaVerified: user.totp_enabled !== 1, ip, userAgent: ua, ttlHours: ttl });
    setSessionCookie(reply, cfg.SESSION_COOKIE_NAME, s.token, s.expiresAt, cfg.COOKIE_SECURE);
    await execute(ctx.db.intranet, 'UPDATE intranet_users SET failed_attempts = 0, locked_until = NULL, last_login_at = UTC_TIMESTAMP(3) WHERE id = ?', [user.id]);
    await logConnection(ctx, { userId: user.id, username: user.username, event: user.totp_enabled ? 'mfa_required' : 'login_success', method, ip, userAgent: ua });
    return s;
  };

  app.get('/csrf', { config: { public: true }, schema: { tags: ['auth'], summary: 'Obtiene el token CSRF (double-submit)' } }, async (req, reply) => {
    let token = req.cookies[CSRF_COOKIE];
    if (!token || !/^[A-Za-z0-9_-]{32,}$/.test(token)) {
      token = randomBytes(32).toString('base64url');
      reply.setCookie(CSRF_COOKIE, token, { httpOnly: false, secure: cfg.COOKIE_SECURE, sameSite: 'strict', path: '/' });
    }
    return { csrfToken: token };
  });

  app.post('/login', {
    config: { public: true, rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { tags: ['auth'], summary: 'Inicio de sesión con usuario y contraseña', body: loginSchema },
  }, async (req, reply) => {
    const ip = ipInfo(ctx, clientIp(req));
    const ua = userAgent(req);
    const { username, password } = req.body;
    // Límite adicional por usuario (independiente de la IP) contra ataques distribuidos.
    const perUser = await ctx.kv.incr(`login:user:${username.toLowerCase()}`, 900);
    if (perUser > 30) throw new AppError(429, 'RATE_LIMITED', 'Demasiados intentos para esta cuenta. Espera unos minutos.');

    const user = await queryOne<IntranetUserRow>(ctx.db.intranet, 'SELECT * FROM intranet_users WHERE username = ?', [username]);
    if (!user) {
      await burnPasswordCheck(password);
      await logConnection(ctx, { userId: null, username, event: 'login_failed', ip, userAgent: ua, detail: 'usuario inexistente' });
      throw unauthorized(GENERIC_LOGIN_ERROR, 'INVALID_CREDENTIALS');
    }
    if (isLocked(user.locked_until)) {
      await logConnection(ctx, { userId: user.id, username, event: 'locked', ip, userAgent: ua });
      throw new AppError(423, 'ACCOUNT_LOCKED', 'Cuenta bloqueada temporalmente por intentos fallidos. Intenta más tarde.');
    }
    const ok = await verifyPassword(user.password_hash, password);
    if (!ok) {
      const attempts = user.failed_attempts + 1;
      const maxAttempts = await getNumberSetting(ctx, 'security.max_failed_attempts', 5);
      const baseMinutes = await getNumberSetting(ctx, 'security.lockout_minutes', 15);
      const lockedUntil = computeLockout(attempts, { maxAttempts, baseMinutes, maxMinutes: 24 * 60 });
      await execute(ctx.db.intranet, 'UPDATE intranet_users SET failed_attempts = ?, locked_until = ? WHERE id = ?', [attempts, lockedUntil, user.id]);
      await logConnection(ctx, { userId: user.id, username, event: lockedUntil ? 'locked' : 'login_failed', ip, userAgent: ua, detail: `intento ${attempts}` });
      throw unauthorized(GENERIC_LOGIN_ERROR, 'INVALID_CREDENTIALS');
    }
    const principal = await loadPrincipal(ctx, user.id, false);
    if (!principal?.active) {
      await logConnection(ctx, { userId: user.id, username, event: 'login_failed', ip, userAgent: ua, detail: principal?.inactiveReason ?? 'inactiva' });
      throw forbidden(principal?.inactiveReason ?? 'Tu cuenta no tiene acceso a la intranet.', 'ACCESS_DENIED');
    }
    await issueSession(reply, user, 'password', ip, ua);
    return { mfaRequired: user.totp_enabled === 1, mustChangePassword: user.must_change_password === 1 };
  });

  app.post('/mfa/verify', {
    config: { allowRestricted: true, rateLimit: { max: 10, timeWindow: '5 minutes' } },
    schema: { tags: ['auth'], body: z.object({ code: z.string().trim().min(6).max(12) }) },
  }, async (req) => {
    const p = req.principal!;
    const user = (await getUserRow(ctx, p.userId))!;
    const ip = ipInfo(ctx, clientIp(req));
    if (!user.totp_enabled || !user.totp_secret_enc) throw badRequest('La verificación en dos pasos no está activada.');
    if (req.session!.mfa_verified === 1) return { ok: true };
    let valid = false;
    const code = req.body.code;
    if (/^\d{6}$/.test(code)) {
      const replayKey = `totp:used:${user.id}:${code}`;
      valid = verifyTotp(new Uint8Array(Buffer.from(ctx.cipher.decrypt(user.totp_secret_enc), 'base64')), code)
        && (await ctx.kv.setNx(replayKey, '1', 90)); // un código no puede reutilizarse
    } else {
      const hashes = JSON.parse((await queryOne<{ r: string | null }>(ctx.db.intranet, 'SELECT recovery_codes_hash AS r FROM intranet_users WHERE id = ?', [user.id]))?.r ?? '[]') as string[];
      const h = hashRecoveryCode(code);
      if (hashes.includes(h)) {
        valid = true;
        await execute(ctx.db.intranet, 'UPDATE intranet_users SET recovery_codes_hash = ? WHERE id = ?', [JSON.stringify(hashes.filter((x) => x !== h)), user.id]);
        await writeAudit(ctx, { actorUserId: user.id, actorLabel: user.username, action: 'mfa.recovery_code_used', module: 'security', entityType: 'user', entityId: user.id, correlationId: req.correlationId });
      }
    }
    if (!valid) {
      await logConnection(ctx, { userId: user.id, username: user.username, event: 'mfa_failed', ip, userAgent: userAgent(req) });
      throw unauthorized('Código de verificación incorrecto.', 'INVALID_MFA');
    }
    await markSessionMfa(ctx, req.session!.id);
    await logConnection(ctx, { userId: user.id, username: user.username, event: 'login_success', method: req.session!.method, ip, userAgent: userAgent(req), detail: '2FA verificado' });
    return { ok: true };
  });

  app.post('/logout', { config: { allowRestricted: true }, schema: { tags: ['auth'] } }, async (req, reply) => {
    await revokeSession(ctx, req.session!.id, req.principal!.userId, 'Cierre de sesión');
    await logConnection(ctx, { userId: req.principal!.userId, username: req.principal!.username, event: 'logout', ip: ipInfo(ctx, clientIp(req)), userAgent: userAgent(req) });
    clearSessionCookie(reply, cfg.SESSION_COOKIE_NAME, cfg.COOKIE_SECURE);
    return { ok: true };
  });

  app.get('/me', { config: { allowRestricted: true }, schema: { tags: ['auth'], summary: 'Usuario autenticado, permisos y navegación' } }, async (req) => {
    const p = req.principal!;
    return {
      user: {
        id: p.userId, username: p.username, displayName: p.displayName, avatarUrl: p.avatarUrl, discordId: p.discordId,
        grade: p.grade, rawGrade: p.rawGrade, gradeLabel: gradeLabel(p.grade), gradeSource: p.gradeSource,
        departments: p.departments, totpEnabled: p.totpEnabled, theme: p.theme, timezone: p.timezone,
      },
      permissions: p.permissions,
      restriction: req.sessionRestriction,
      navigation: req.sessionRestriction ? [] : filterNavigation(new Set(p.permissions)),
      session: { method: req.session!.method, expiresAt: req.session!.expires_at },
      features: { discord: Boolean(discord) },
    };
  });

  app.post('/password', {
    config: { allowRestricted: true, rateLimit: { max: 5, timeWindow: '10 minutes' } },
    schema: { tags: ['auth'], body: z.object({ currentPassword: z.string().max(256).optional(), newPassword: passwordSchema }) },
  }, async (req) => {
    const p = req.principal!;
    const user = (await getUserRow(ctx, p.userId))!;
    if (req.sessionRestriction === 'mfa_pending') throw forbidden('Completa primero la verificación en dos pasos.');
    // Con contraseña existente se exige la actual (salvo sesión verificada por Discord: recuperación).
    if (user.password_hash && req.session!.method === 'password') {
      if (!req.body.currentPassword || !(await verifyPassword(user.password_hash, req.body.currentPassword))) {
        throw unauthorized('La contraseña actual no es correcta.', 'INVALID_PASSWORD');
      }
    }
    if (req.body.currentPassword && req.body.currentPassword === req.body.newPassword) throw badRequest('La nueva contraseña debe ser distinta de la actual.');
    if (req.body.newPassword.toLowerCase().includes(user.username.toLowerCase())) throw badRequest('La contraseña no puede contener tu nombre de usuario.');
    await execute(ctx.db.intranet, 'UPDATE intranet_users SET password_hash = ?, must_change_password = 0, password_changed_at = UTC_TIMESTAMP(3) WHERE id = ?', [await hashPassword(req.body.newPassword), user.id]);
    const revoked = await revokeAllSessions(ctx, user.id, user.id, 'Cambio de contraseña', req.session!.id);
    await invalidatePrincipal(ctx, user.id);
    await logConnection(ctx, { userId: user.id, username: user.username, event: 'password_changed', ip: ipInfo(ctx, clientIp(req)), userAgent: userAgent(req) });
    await writeAudit(ctx, { actorUserId: user.id, actorLabel: user.username, action: 'password.change', module: 'security', entityType: 'user', entityId: user.id, after: { otherSessionsRevoked: revoked }, correlationId: req.correlationId });
    return { ok: true, otherSessionsRevoked: revoked };
  });

  app.post('/mfa/setup', { config: { allowRestricted: true }, schema: { tags: ['auth'] } }, async (req) => {
    const p = req.principal!;
    if (req.sessionRestriction === 'mfa_pending' || req.sessionRestriction === 'password_change') throw forbidden();
    if (p.totpEnabled) throw badRequest('La verificación en dos pasos ya está activada.');
    const secret = generateTotpSecret();
    await ctx.kv.set(`totp:pending:${p.userId}`, ctx.cipher.encrypt(Buffer.from(secret).toString('base64')), 600);
    const uri = totpUri('Intranet FiveM', p.username, secret);
    return { uri, secret: totpSecretToBase32(secret), qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) };
  });

  app.post('/mfa/enable', { config: { allowRestricted: true }, schema: { tags: ['auth'], body: z.object({ code: totpCodeSchema }) } }, async (req) => {
    const p = req.principal!;
    if (req.sessionRestriction === 'mfa_pending' || req.sessionRestriction === 'password_change') throw forbidden();
    const pending = await ctx.kv.get(`totp:pending:${p.userId}`);
    if (!pending) throw badRequest('La configuración expiró. Vuelve a generar el código QR.');
    const secretB64 = ctx.cipher.decrypt(pending);
    if (!verifyTotp(new Uint8Array(Buffer.from(secretB64, 'base64')), req.body.code)) throw badRequest('Código incorrecto. Revisa la hora de tu dispositivo.');
    const { codes, hashes } = generateRecoveryCodes();
    await execute(ctx.db.intranet, 'UPDATE intranet_users SET totp_secret_enc = ?, totp_enabled = 1, recovery_codes_hash = ? WHERE id = ?', [ctx.cipher.encrypt(secretB64), JSON.stringify(hashes), p.userId]);
    await markSessionMfa(ctx, req.session!.id);
    await ctx.kv.del(`totp:pending:${p.userId}`);
    await invalidatePrincipal(ctx, p.userId);
    await logConnection(ctx, { userId: p.userId, username: p.username, event: 'mfa_enabled', ip: ipInfo(ctx, clientIp(req)), userAgent: userAgent(req) });
    await writeAudit(ctx, { actorUserId: p.userId, actorLabel: p.username, action: 'mfa.enable', module: 'security', entityType: 'user', entityId: p.userId, correlationId: req.correlationId });
    return { recoveryCodes: codes };
  });

  app.post('/mfa/disable', { schema: { tags: ['auth'], body: z.object({ password: z.string().max(256), code: totpCodeSchema }) } }, async (req) => {
    const p = req.principal!;
    const user = (await getUserRow(ctx, p.userId))!;
    const minGrade = await getNumberSetting(ctx, 'security.require_mfa_min_grade', 80);
    if (minGrade > 0 && p.grade >= minGrade) throw forbidden('Tu rango requiere mantener la verificación en dos pasos.');
    if (!(await verifyPassword(user.password_hash, req.body.password))) throw unauthorized('Contraseña incorrecta.', 'INVALID_PASSWORD');
    if (!user.totp_secret_enc || !verifyTotp(new Uint8Array(Buffer.from(ctx.cipher.decrypt(user.totp_secret_enc), 'base64')), req.body.code)) throw unauthorized('Código incorrecto.', 'INVALID_MFA');
    await execute(ctx.db.intranet, 'UPDATE intranet_users SET totp_secret_enc = NULL, totp_enabled = 0, recovery_codes_hash = NULL WHERE id = ?', [p.userId]);
    await invalidatePrincipal(ctx, p.userId);
    await logConnection(ctx, { userId: p.userId, username: p.username, event: 'mfa_disabled', ip: ipInfo(ctx, clientIp(req)), userAgent: userAgent(req) });
    await writeAudit(ctx, { actorUserId: p.userId, actorLabel: p.username, action: 'mfa.disable', module: 'security', entityType: 'user', entityId: p.userId, correlationId: req.correlationId });
    return { ok: true };
  });

  app.post('/password-reset/redeem', {
    config: { public: true, rateLimit: { max: 5, timeWindow: '15 minutes' } },
    schema: { tags: ['auth'], body: z.object({ token: z.string().min(20).max(100), newPassword: passwordSchema }) },
  }, async (req) => {
    const hash = sha256Hex(req.body.token);
    const row = await queryOne<{ id: number; user_id: number; expires_at: Date; used_at: Date | null }>(
      ctx.db.intranet, 'SELECT id, user_id, expires_at, used_at FROM intranet_password_resets WHERE token_hash = ?', [hash],
    );
    if (!row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) throw badRequest('El enlace de recuperación no es válido o expiró.', 'INVALID_RESET_TOKEN');
    const used = await execute(ctx.db.intranet, 'UPDATE intranet_password_resets SET used_at = UTC_TIMESTAMP(3) WHERE id = ? AND used_at IS NULL', [row.id]);
    if (used.affectedRows !== 1) throw badRequest('El enlace ya fue utilizado.', 'INVALID_RESET_TOKEN');
    await execute(ctx.db.intranet, 'UPDATE intranet_users SET password_hash = ?, must_change_password = 0, password_changed_at = UTC_TIMESTAMP(3), failed_attempts = 0, locked_until = NULL WHERE id = ?', [await hashPassword(req.body.newPassword), row.user_id]);
    await revokeAllSessions(ctx, row.user_id, null, 'Restablecimiento de contraseña');
    await invalidatePrincipal(ctx, row.user_id);
    await logConnection(ctx, { userId: row.user_id, event: 'password_reset', ip: ipInfo(ctx, clientIp(req)), userAgent: userAgent(req) });
    await writeAudit(ctx, { actorUserId: row.user_id, action: 'password.reset_redeemed', module: 'security', entityType: 'user', entityId: row.user_id, correlationId: req.correlationId });
    return { ok: true };
  });

  // ── Sesiones propias ───────────────────────────────────────────────────────────────
  app.get('/sessions', { schema: { tags: ['auth'], summary: 'Sesiones activas propias' } }, async (req) => {
    const rows = await query<{ id: string; method: string; created_at: Date; last_seen_at: Date; expires_at: Date; ip_masked: string | null; country: string | null; user_agent: string | null }>(
      ctx.db.intranet,
      `SELECT id, method, created_at, last_seen_at, expires_at, ip_masked, country, user_agent FROM intranet_auth_sessions
        WHERE user_id = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP(3) ORDER BY last_seen_at DESC`,
      [req.principal!.userId],
    );
    // El identificador expuesto es un prefijo del hash (nunca el token).
    return rows.map((r) => ({ ...r, id: r.id.slice(0, 16), current: r.id === req.session!.id }));
  });

  app.delete('/sessions/:id', { schema: { tags: ['auth'], params: z.object({ id: z.string().regex(/^[0-9a-f]{16}$/) }) } }, async (req) => {
    const row = await queryOne<{ id: string }>(ctx.db.intranet,
      'SELECT id FROM intranet_auth_sessions WHERE user_id = ? AND id LIKE ? AND revoked_at IS NULL', [req.principal!.userId, `${req.params.id}%`]);
    if (!row) throw notFound('Sesión no encontrada.');
    await revokeSession(ctx, row.id, req.principal!.userId, 'Cierre remoto por el usuario');
    await logConnection(ctx, { userId: req.principal!.userId, username: req.principal!.username, event: 'session_revoked', ip: ipInfo(ctx, clientIp(req)), userAgent: userAgent(req), detail: 'cierre remoto propio' });
    return { ok: true };
  });

  app.post('/sessions/revoke-others', { schema: { tags: ['auth'] } }, async (req) => {
    const n = await revokeAllSessions(ctx, req.principal!.userId, req.principal!.userId, 'Cierre de otras sesiones', req.session!.id);
    return { revoked: n };
  });

  app.get('/access-history', { schema: { tags: ['auth'] } }, async (req) => {
    return query(ctx.db.intranet,
      `SELECT id, event, method, ip_masked, country, user_agent, detail, created_at FROM intranet_connection_logs
        WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`, [req.principal!.userId]);
  });

  app.patch('/preferences', { schema: { tags: ['auth'], body: z.object({ theme: z.enum(['dark', 'light', 'system']).optional(), timezone: z.string().max(64).optional() }) } }, async (req) => {
    if (req.body.timezone) {
      try { new Intl.DateTimeFormat('es-AR', { timeZone: req.body.timezone }); } catch { throw badRequest('Zona horaria inválida.'); }
    }
    await execute(ctx.db.intranet, 'UPDATE intranet_users SET theme = COALESCE(?, theme), timezone = COALESCE(?, timezone) WHERE id = ?', [req.body.theme ?? null, req.body.timezone ?? null, req.principal!.userId]);
    await invalidatePrincipal(ctx, req.principal!.userId);
    return { ok: true };
  });

  // ── Discord OAuth2 ────────────────────────────────────────────────────────────────
  app.get('/discord', { config: { public: true, rateLimit: { max: 20, timeWindow: '1 minute' } }, schema: { tags: ['auth'], querystring: z.object({ link: z.literal('1').optional() }) } }, async (req, reply) => {
    if (!discord) throw new AppError(404, 'DISCORD_DISABLED', 'Discord OAuth2 no está configurado.');
    const state = generateState();
    const linkUser = req.query.link === '1' && req.principal && !req.sessionRestriction ? req.principal.userId : null;
    await ctx.kv.set(`oauth:state:${state}`, JSON.stringify({ linkUser }), 600);
    reply.setCookie('intranet_oauth_state', state, { httpOnly: true, secure: cfg.COOKIE_SECURE, sameSite: 'lax', path: '/api/auth/discord', maxAge: 600 });
    const scopes = cfg.DISCORD_GUILD_ID && cfg.DISCORD_REQUIRE_GUILD ? ['identify', 'guilds'] : ['identify'];
    return reply.redirect(discord.createAuthorizationURL(state, null, scopes).toString());
  });

  app.get('/discord/callback', {
    config: { public: true, rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: { tags: ['auth'], querystring: z.object({ code: z.string().max(200).optional(), state: z.string().max(200).optional(), error: z.string().max(100).optional() }) },
  }, async (req, reply) => {
    const fail = (code: string) => reply.redirect(`/login?error=${encodeURIComponent(code)}`);
    if (!discord) return fail('discord_disabled');
    const ip = ipInfo(ctx, clientIp(req));
    const ua = userAgent(req);
    const cookieState = req.cookies['intranet_oauth_state'];
    reply.clearCookie('intranet_oauth_state', { path: '/api/auth/discord' });
    if (req.query.error || !req.query.code || !req.query.state || req.query.state !== cookieState) return fail('oauth_state');
    const stored = await ctx.kv.get(`oauth:state:${req.query.state}`);
    await ctx.kv.del(`oauth:state:${req.query.state}`);
    if (!stored) return fail('oauth_state');
    const { linkUser } = JSON.parse(stored) as { linkUser: number | null };

    let discordUser: { id: string; username: string; global_name?: string | null; avatar?: string | null };
    try {
      const tokens = await discord.validateAuthorizationCode(req.query.code, null);
      const res = await fetch('https://discord.com/api/v10/users/@me', { headers: { Authorization: `Bearer ${tokens.accessToken()}` }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) return fail('discord_api');
      discordUser = (await res.json()) as typeof discordUser;
      if (cfg.DISCORD_GUILD_ID && cfg.DISCORD_REQUIRE_GUILD) {
        const g = await fetch('https://discord.com/api/v10/users/@me/guilds', { headers: { Authorization: `Bearer ${tokens.accessToken()}` }, signal: AbortSignal.timeout(8000) });
        const guilds = g.ok ? ((await g.json()) as { id: string }[]) : [];
        if (!guilds.some((x) => x.id === cfg.DISCORD_GUILD_ID)) {
          await logConnection(ctx, { userId: null, username: discordUser.username, event: 'oauth_denied', method: 'discord', ip, userAgent: ua, detail: 'no pertenece al servidor de Discord' });
          return fail('not_authorized');
        }
      }
    } catch (err) {
      req.log.warn({ err }, 'Fallo en OAuth2 de Discord');
      return fail('discord_api');
    }
    if (!/^\d{17,20}$/.test(discordUser.id)) return fail('discord_api');
    const avatar = discordUser.avatar ? `https://cdn.discordapp.com/avatars/${discordUser.id}/${discordUser.avatar}.png?size=128` : null;

    // Vinculación desde una sesión ya iniciada.
    if (linkUser) {
      const taken = await queryOne<{ id: number }>(ctx.db.intranet, 'SELECT id FROM intranet_users WHERE discord_id = ? AND id <> ?', [discordUser.id, linkUser]);
      if (taken) return reply.redirect('/perfil?discord=already_linked');
      await execute(ctx.db.intranet, 'UPDATE intranet_users SET discord_id = ?, avatar_url = COALESCE(?, avatar_url) WHERE id = ?', [discordUser.id, avatar, linkUser]);
      await execute(ctx.db.intranet, `INSERT INTO intranet_identity_links (user_id, type, value, verified_method) VALUES (?, 'discord', ?, 'discord_oauth')
        ON DUPLICATE KEY UPDATE verified_at = IF(user_id = VALUES(user_id), UTC_TIMESTAMP(3), verified_at)`, [linkUser, discordUser.id]);
      await invalidatePrincipal(ctx, linkUser);
      await logConnection(ctx, { userId: linkUser, event: 'oauth_linked', method: 'discord', ip, userAgent: ua });
      await writeAudit(ctx, { actorUserId: linkUser, action: 'identity.link_discord', module: 'identities', entityType: 'user', entityId: linkUser, after: { discordId: discordUser.id }, correlationId: req.correlationId });
      return reply.redirect('/perfil?discord=linked');
    }

    // Inicio de sesión: la pertenencia al Discord NO otorga acceso. Debe existir una cuenta interna autorizada.
    let user = await queryOne<IntranetUserRow>(ctx.db.intranet, 'SELECT * FROM intranet_users WHERE discord_id = ?', [discordUser.id]);
    if (!user) {
      const bm = await queryOne<{ id: number }>(ctx.db.fivem, 'SELECT id FROM bm_admin_users WHERE discord_id = ? AND active = 1', [discordUser.id]);
      if (bm) {
        user = await queryOne<IntranetUserRow>(ctx.db.intranet, 'SELECT * FROM intranet_users WHERE bm_admin_user_id = ? AND discord_id IS NULL', [bm.id]);
        if (user) {
          await execute(ctx.db.intranet, 'UPDATE intranet_users SET discord_id = ? WHERE id = ?', [discordUser.id, user.id]);
          await execute(ctx.db.intranet, "INSERT IGNORE INTO intranet_identity_links (user_id, type, value, verified_method) VALUES (?, 'discord', ?, 'discord_oauth')", [user.id, discordUser.id]);
          user.discord_id = discordUser.id;
        }
      }
    }
    if (!user) {
      await logConnection(ctx, { userId: null, username: `discord:${discordUser.username}`.slice(0, 64), event: 'oauth_denied', method: 'discord', ip, userAgent: ua, detail: 'sin cuenta interna autorizada' });
      return fail('not_authorized');
    }
    if (isLocked(user.locked_until)) return fail('locked');
    const principal = await loadPrincipal(ctx, user.id, false);
    if (!principal?.active) {
      await logConnection(ctx, { userId: user.id, username: user.username, event: 'oauth_denied', method: 'discord', ip, userAgent: ua, detail: principal?.inactiveReason ?? 'inactiva' });
      return fail('access_revoked');
    }
    if (avatar && avatar !== user.avatar_url) await execute(ctx.db.intranet, 'UPDATE intranet_users SET avatar_url = ? WHERE id = ?', [avatar, user.id]);
    await issueSession(reply, user, 'discord', ip, ua);
    return reply.redirect(user.totp_enabled ? '/login/verificacion' : '/dashboard');
  });

};

export default authRoutes;
