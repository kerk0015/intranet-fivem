import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LIVE_SERVER_KEY } from '../../apps/api/src/lib/live';
import { bridge, type Client, createTestApp, createUser, login, P1 } from './helpers';

let app: FastifyInstance;
let ceo: Client;
const ids = [`license:${P1}`, 'steam:110000100000001', 'discord:300000000000000001', 'ip:203.0.113.45'];
beforeAll(async () => {
  app = await createTestApp();
  ceo = await login(app, await createUser(app, { grade: 100 }));
});
afterAll(async () => { await app.close(); });

describe('intranet_bridge: autenticidad', () => {
  it('rechaza firma alterada, secreto incorrecto, reloj desfasado y nonce repetido', async () => {
    expect((await bridge(app, '/heartbeat', { players: 1, maxPlayers: 64 }, { tamper: true })).json['error']).toBe('BRIDGE_SIGNATURE');
    expect((await bridge(app, '/heartbeat', { players: 1, maxPlayers: 64 }, { secret: 'z'.repeat(48) })).json['error']).toBe('BRIDGE_SIGNATURE');
    expect((await bridge(app, '/heartbeat', { players: 1, maxPlayers: 64 }, { ts: Math.floor(Date.now() / 1000) - 600 })).json['error']).toBe('BRIDGE_SKEW');
    const nonce = randomBytes(12).toString('hex');
    expect((await bridge(app, '/heartbeat', { players: 1, maxPlayers: 64 }, { nonce })).status).toBe(200);
    expect((await bridge(app, '/heartbeat', { players: 1, maxPlayers: 64 }, { nonce })).json['error']).toBe('BRIDGE_REPLAY');
  });
  it('las rutas del bridge no aceptan sesiones de usuario', async () => {
    expect((await ceo.req('POST', '/api/bridge/heartbeat', { players: 1, maxPlayers: 1 })).status).toBe(401);
  });
});

describe('intranet_bridge: sincronización en tiempo real', () => {
  it('heartbeat y jugadores conectados (datos en vivo, sin IP)', async () => {
    await bridge(app, '/heartbeat', { serverName: 'Prueba', players: 1, maxPlayers: 64, uptimeSeconds: 120 });
    expect((await ceo.req('GET', '/api/status')).json!['fivem']).toMatchObject({ online: true, players: 1, maxPlayers: 64 });
    await bridge(app, '/players', { players: [{ serverId: 7, name: 'Uno', identifiers: ids, health: 150, maxHealth: 200, armor: 40, job: 'police', jobGrade: 30, ping: 30 }] });
    const online = (await ceo.req('GET', '/api/players/online')).json!;
    expect(online['source']).toBe('bridge');
    expect(online['players'][0]).toMatchObject({ identifier: P1, serverId: 7, health: 150 });
    const p = (await ceo.req('GET', `/api/players/${P1}`)).json!;
    expect(p['state']['live']).toMatchObject({ health: 150, armor: 40 });
    expect((await ceo.req('GET', '/api/players?q=7')).json!['items'][0]['identifier']).toBe(P1);
    expect(JSON.stringify(online)).not.toContain('203.0.113');
  });
  it('eventos idempotentes: conexión y desconexión con último estado', async () => {
    const r1 = await bridge(app, '/events', { events: [
      { type: 'player_connected', eventId: 'evt-connect-0001', serverId: 7, name: 'Uno', identifiers: ids, ip: '203.0.113.45' },
      { type: 'player_connected', eventId: 'evt-connect-0001', serverId: 7, name: 'Uno', identifiers: ids },
    ] });
    expect(r1.json['processed']).toBe(1);
    await bridge(app, '/events', { events: [{ type: 'player_dropped', eventId: 'evt-drop-000001', serverId: 7, identifiers: ids, reason: 'Salió', lastState: { health: 120, maxHealth: 200, armor: 10, isDead: false } }] });
    const conns = (await ceo.req('GET', `/api/players/${P1}/connections`)).json!['sessions'];
    expect(conns[0]).toMatchObject({ ip_masked: '203.0.x.x', disconnect_reason: 'Salió' });
    const [rows] = await app.ctx.db.intranet.query('SELECT ip_enc FROM intranet_fivem_sessions LIMIT 1');
    expect(String((rows as { ip_enc: string }[])[0]!.ip_enc)).not.toContain('203.0');
    expect((await ceo.req('GET', `/api/players/${P1}`)).json!['state']['lastRecorded']).toMatchObject({ health: 120, armor: 10 });
  });
  it('recuperación ante desconexión de FiveM: sin heartbeat los datos en vivo se marcan como no disponibles', async () => {
    const live = JSON.parse((await app.ctx.kv.get(LIVE_SERVER_KEY))!);
    await app.ctx.kv.set(LIVE_SERVER_KEY, JSON.stringify({ ...live, lastHeartbeatAt: new Date(Date.now() - 10 * 60_000).toISOString() }));
    expect((await ceo.req('GET', '/api/status')).json!['fivem']['online']).toBe(false);
    expect((await ceo.req('GET', '/api/players/online')).json!['source']).toBe('database');
    expect((await ceo.req('POST', '/api/actions', { type: 'kick', payload: { serverId: 7, reason: 'Prueba' }, targetIdentifier: P1, reason: 'Prueba de expulsión' })).json!['error']).toBe('BRIDGE_OFFLINE');
    await bridge(app, '/heartbeat', { players: 1, maxPlayers: 64 });
    expect((await ceo.req('GET', '/api/status')).json!['fivem']['online']).toBe(true);
  });
});

describe('cola de acciones: pendiente → ejecutando → completada / fallida', () => {
  it('ciclo completo con idempotencia y admin_permissions', async () => {
    const req = await ceo.req('POST', '/api/actions', { type: 'kick', payload: { serverId: 7, reason: 'Comportamiento' }, targetIdentifier: P1, reason: 'Expulsión de prueba' });
    expect(req.json!['status']).toBe('pending');
    expect((await ceo.req('POST', '/api/actions', { type: 'kick', payload: { serverId: 7, reason: 'Comportamiento' }, targetIdentifier: P1, reason: 'Expulsión de prueba' })).json!['error']).toBe('DUPLICATE_ACTION');
    expect((await ceo.req('POST', '/api/actions', { type: 'kick', payload: { serverId: 7, reason: 'Campo extra descartado', extra: 'rm -rf' }, targetIdentifier: P1, reason: 'Payload alterado' })).status).toBe(200);
    expect((await ceo.req('POST', '/api/actions', { type: 'exec', payload: { cmd: 'quit' }, targetIdentifier: null, reason: 'Comando libre' })).status).toBe(400);
    const claim = await bridge(app, '/actions/claim', { limit: 10 });
    const mine = claim.json['actions'].find((a: { id: string }) => a.id === req.json!['id']);
    expect(mine).toMatchObject({ type: 'kick', payload: { serverId: 7, reason: 'Comportamiento' } });
    expect(claim.json['actions'].every((a: { payload: Record<string, unknown> }) => !('extra' in a.payload))).toBe(true);
    expect((await ceo.req('GET', `/api/actions/${req.json!['id']}`)).json!['status']).toBe('executing');
    await bridge(app, `/actions/${req.json!['id']}/result`, { status: 'completed' });
    expect((await ceo.req('GET', `/api/actions/${req.json!['id']}`)).json!['status']).toBe('completed');
    const mod = await login(app, await createUser(app, { grade: 30 }));
    expect((await mod.req('POST', '/api/actions', { type: 'setjob', payload: { serverId: 7, job: 'police', grade: 1 }, targetIdentifier: P1, reason: 'Sin grado suficiente' })).status).toBe(403);
  });
  it('vinculación de identidad por código in-game', async () => {
    const u = await createUser(app, { grade: 30, discordId: '300000000000000099' });
    const c = await login(app, u);
    const code = (await c.req('POST', '/api/identities/link-code')).json!['code'];
    await bridge(app, '/events', { events: [{ type: 'link_code', eventId: `evt-link-${code}`, code, serverId: 9, identifiers: ['license:' + 'c'.repeat(40), 'discord:300000000000000001'] }] });
    const [r1] = await app.ctx.db.intranet.query('SELECT type FROM intranet_identity_links WHERE user_id = ?', [u.id]);
    expect(r1 as unknown[]).toHaveLength(0);
    const u2 = await createUser(app, { grade: 30 });
    const c2 = await login(app, u2);
    const code2 = (await c2.req('POST', '/api/identities/link-code')).json!['code'];
    await bridge(app, '/events', { events: [{ type: 'link_code', eventId: `evt-link-${code2}`, code: code2, serverId: 9, identifiers: ['license:' + 'd'.repeat(40), 'steam:110000100000002'] }] });
    const [r2] = await app.ctx.db.intranet.query('SELECT type FROM intranet_identity_links WHERE user_id = ? ORDER BY type', [u2.id]);
    expect((r2 as { type: string }[]).map((x) => x.type)).toEqual(['license', 'steam64']);
  });
});

describe('auditoría inmutable', () => {
  it('registra acciones, impide UPDATE/DELETE y la cadena es íntegra', async () => {
    const [rows] = await app.ctx.db.intranet.query("SELECT COUNT(*) AS c FROM intranet_audit_logs WHERE module = 'fivem'");
    expect(Number((rows as { c: number }[])[0]!.c)).toBeGreaterThan(0);
    await expect(app.ctx.db.intranet.query("UPDATE intranet_audit_logs SET reason = 'x'")).rejects.toThrow(/inmutable/);
    await expect(app.ctx.db.intranet.query('DELETE FROM intranet_audit_logs')).rejects.toThrow(/inmutable/);
    const v = (await ceo.req('GET', '/api/audit/verify')).json!;
    expect(v['valid']).toBe(true);
    const list = (await ceo.req('GET', '/api/audit?pageSize=100')).json!['items'] as { before_data: unknown; after_data: unknown }[];
    expect(JSON.stringify(list)).not.toMatch(/argon2|totp_secret/);
  });
  it('un moderador no puede consultar la auditoría', async () => {
    const mod = await login(app, await createUser(app, { grade: 30 }));
    expect((await mod.req('GET', '/api/audit')).status).toBe(403);
  });
});
