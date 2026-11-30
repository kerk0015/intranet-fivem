import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, createTestApp, createUser, login } from './helpers';

let app: FastifyInstance;
beforeAll(async () => { app = await createTestApp(); });
afterAll(async () => { await app.close(); });

describe('autenticación con credenciales', () => {
  it('mensaje genérico para usuario inexistente y contraseña incorrecta', async () => {
    const u = await createUser(app, { grade: 30 });
    const c = new Client(app);
    const a = await c.req('POST', '/api/auth/login', { username: 'no-existe', password: 'x' });
    const b = await c.req('POST', '/api/auth/login', { username: u.username, password: 'incorrecta' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.json!['message']).toBe(b.json!['message']);
  });

  it('exige CSRF y Origin en mutaciones', async () => {
    const u = await createUser(app, { grade: 30 });
    const c = new Client(app);
    expect((await c.req('POST', '/api/auth/login', { username: u.username, password: u.password }, { csrf: false })).json!['error']).toBe('CSRF_TOKEN');
    expect((await c.req('POST', '/api/auth/login', { username: u.username, password: u.password }, { origin: 'https://evil.example' })).json!['error']).toBe('CSRF_ORIGIN');
    const r = await c.req('POST', '/api/auth/login', { username: u.username, password: u.password });
    expect(r.status).toBe(200);
  });

  it('bloqueo temporal tras intentos fallidos y registro en historial', async () => {
    const u = await createUser(app, { grade: 30 });
    const c = new Client(app);
    for (let i = 0; i < 5; i++) await c.req('POST', '/api/auth/login', { username: u.username, password: 'mal' });
    const r = await c.req('POST', '/api/auth/login', { username: u.username, password: u.password });
    expect(r.status).toBe(423);
    const [rows] = await app.ctx.db.intranet.query("SELECT event FROM intranet_connection_logs WHERE user_id = ? ORDER BY id", [u.id]);
    expect((rows as { event: string }[]).map((x) => x.event)).toContain('locked');
  });

  it('cambio obligatorio de la contraseña inicial restringe el resto de la API', async () => {
    const u = await createUser(app, { grade: 30, mustChange: true });
    const c = await login(app, u);
    expect((await c.req('GET', '/api/players')).json!['error']).toBe('SESSION_PASSWORD_CHANGE');
    expect((await c.req('GET', '/api/auth/me')).json!['restriction']).toBe('password_change');
    expect((await c.req('POST', '/api/auth/password', { currentPassword: u.password, newPassword: 'corta' })).status).toBe(400);
    expect((await c.req('POST', '/api/auth/password', { currentPassword: u.password, newPassword: 'OtraClaveSegura2027' })).status).toBe(200);
    expect((await c.req('GET', '/api/players')).status).toBe(200);
  });

  it('2FA: sin verificar no hay acceso; códigos incorrectos se rechazan', async () => {
    const u = await createUser(app, { grade: 80 });
    const c = new Client(app);
    const r = await c.req('POST', '/api/auth/login', { username: u.username, password: u.password });
    expect(r.json!['mfaRequired']).toBe(true);
    expect((await c.req('GET', '/api/dashboard/summary')).json!['error']).toBe('SESSION_MFA_PENDING');
    expect((await c.req('POST', '/api/auth/mfa/verify', { code: '000000' })).status).toBe(401);
  });

  it('rango que exige 2FA sin configurarla queda restringido a la configuración', async () => {
    const u = await createUser(app, { grade: 80, mfa: false });
    const c = await login(app, u);
    expect((await c.req('GET', '/api/auth/me')).json!['restriction']).toBe('mfa_setup');
    expect((await c.req('GET', '/api/staff')).status).toBe(403);
    expect((await c.req('POST', '/api/auth/mfa/setup')).status).toBe(200);
  });

  it('cierre de sesión y cierre remoto de sesiones propias', async () => {
    const u = await createUser(app, { grade: 30 });
    const a = await login(app, u);
    const b = await login(app, u);
    const sessions = (await a.req('GET', '/api/auth/sessions')).json as unknown as { id: string; current: boolean }[];
    expect(sessions.length).toBe(2);
    const other = sessions.find((s) => !s.current)!;
    expect((await a.req('DELETE', `/api/auth/sessions/${other.id}`)).status).toBe(200);
    expect((await b.req('GET', '/api/auth/me')).status).toBe(401);
    expect((await a.req('POST', '/api/auth/logout')).status).toBe(200);
    expect((await a.req('GET', '/api/auth/me')).status).toBe(401);
  });

  it('revocación inmediata si la cuenta administrativa del juego se desactiva', async () => {
    const u = await createUser(app, { grade: 0, bmAdminUserId: 10 });
    const c = await login(app, u);
    expect((await c.req('GET', '/api/auth/me')).json!['user']['grade']).toBe(50);
    await app.ctx.db.fivem.query('UPDATE bm_admin_users SET active = 0 WHERE id = 10');
    await app.ctx.kv.del(`principal:${u.id}`);
    const r = await c.req('GET', '/api/auth/me');
    expect(r.status).toBe(401);
    expect(r.json!['error']).toBe('ACCESS_REVOKED');
    await app.ctx.db.fivem.query('UPDATE bm_admin_users SET active = 1 WHERE id = 10');
  });

  it('grado no canónico (99) se trata como COO, nunca como CEO', async () => {
    const u = await createUser(app, { grade: 0, bmAdminUserId: 12 });
    const c = await login(app, u);
    const me = (await c.req('GET', '/api/auth/me')).json!;
    expect(me['user']['grade']).toBe(90);
    expect(me['permissions']).not.toContain('ceo.panel');
  });

  it('rate limiting del inicio de sesión por IP', async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) {
      const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-test-ratelimit': 'on', origin: 'http://localhost:3000' }, payload: {} });
      last = r.statusCode;
    }
    expect(last).toBe(429);
  });

  it('Discord OAuth2: estado inválido redirige con error (sin otorgar acceso)', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/auth/discord/callback?code=x&state=y' });
    expect([302, 303]).toContain(r.statusCode);
    expect(r.headers.location).toMatch(/\/login\?error=(oauth_state|discord_disabled)/);
  });

  it('enlace de recuperación de un solo uso', async () => {
    const ceo = await createUser(app, { grade: 100 });
    const target = await createUser(app, { grade: 30 });
    const c = await login(app, ceo);
    const r = await c.req('POST', `/api/staff/${target.id}/reset-access`, { reason: 'Prueba de restablecimiento' });
    expect(r.status).toBe(200);
    const token = new URL(r.json!['resetLink']).searchParams.get('token')!;
    const anon = new Client(app);
    expect((await anon.req('POST', '/api/auth/password-reset/redeem', { token, newPassword: 'Recuperada-Segura-1' })).status).toBe(200);
    expect((await anon.req('POST', '/api/auth/password-reset/redeem', { token, newPassword: 'Recuperada-Segura-2' })).status).toBe(400);
    await login(app, { ...target, password: 'Recuperada-Segura-1' });
  });
});
