import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Client, createTestApp, createUser, login, P1, P2 } from './helpers';

let app: FastifyInstance;
let ceo: Client;
beforeAll(async () => {
  app = await createTestApp();
  ceo = await login(app, await createUser(app, { grade: 100 }));
});
afterAll(async () => { await app.close(); });

describe('jefes de facciones y mafias (API)', () => {
  it('jefatura por grado máximo con alias fuera de servicio y trabajo secundario', async () => {
    const set = (job: string, body: Record<string, unknown>) => ceo.req('PUT', `/api/factions/${job}/settings`, { logoUrl: null, active: true, notes: null, offDutyOf: null, reason: 'Clasificación de prueba', ...body });
    expect((await set('police', { category: 'emergency', isOrganization: true })).status).toBe(200);
    expect((await set('offpolice', { category: 'emergency', isOrganization: false, offDutyOf: 'police' })).status).toBe(200);
    expect((await set('mechanic', { category: 'business', isOrganization: true })).status).toBe(200);
    expect((await set('ambulance', { category: 'emergency', isOrganization: true })).status).toBe(200);
    expect((await set('police', { category: 'emergency', isOrganization: true, offDutyOf: 'inexistente' })).status).toBe(400);
    const items = (await ceo.req('GET', '/api/factions/bosses')).json!['items'] as { job: string; maxGrade: number; vacant: boolean; bosses: { identifier: string; slot: string; viaOffDuty: string | null }[] }[];
    const police = items.find((i) => i.job === 'police')!;
    expect(police.maxGrade).toBe(30);
    expect(police.bosses.map((b) => b.identifier).sort()).toEqual([P1, P2]);
    expect(police.bosses.find((b) => b.identifier === P2)!.viaOffDuty).toBe('offpolice');
    expect(items.find((i) => i.job === 'mechanic')!.bosses[0]!.slot).toBe('job2');
    expect(items.find((i) => i.job === 'ambulance')!.vacant).toBe(true);
  });

  it('jefes de mafia por rank 1 con inconsistencias de jefe_id', async () => {
    const items = (await ceo.req('GET', '/api/mafias/bosses')).json!['items'] as { name: string; status: string; bosses: { identifier: string }[]; inconsistencies: { code: string }[] }[];
    expect(items.find((m) => m.name === 'mafia_prueba')!.bosses.map((b) => b.identifier)).toEqual([P1]);
    const noBoss = items.find((m) => m.name === 'mafia_sin_jefe')!;
    expect(noBoss.status).toBe('Sin jefe registrado');
    expect(noBoss.inconsistencies.map((i) => i.code)).toContain('JEFE_ID_MISMATCH');
    const inv = (await ceo.req('GET', '/api/mafias/mrv_mafias/1/inventory')).json!;
    expect(inv['inventories'][0]['items'][0]['name']).toBe('ammo-9');
  });
});

describe('jugadores', () => {
  it('búsqueda por SteamID64, Discord, identifier y filtro por mafia', async () => {
    expect((await ceo.req('GET', '/api/players?q=76561198000000001')).json!['items'][0]['identifier']).toBe(P1);
    expect((await ceo.req('GET', '/api/players?q=300000000000000001')).json!['items'][0]['identifier']).toBe(P1);
    expect((await ceo.req('GET', `/api/players?q=license:${P2}`)).json!['items'][0]['identifier']).toBe(P2);
    expect((await ceo.req('GET', '/api/players?mafia=mafia_prueba')).json!['total']).toBe(2);
    expect((await ceo.req('GET', '/api/players?sort=;DROP TABLE users')).status).toBe(200);
  });

  it('ficha: distingue datos en vivo de persistidos y detecta steam con Discord', async () => {
    const p = (await ceo.req('GET', `/api/players/${P1}`)).json!;
    expect(p['state']['live']).toBeNull();
    expect(p['state']['persisted']['hunger']).toBe(50.5);
    expect(p['connection']['source']).toBe('database');
    const p2 = (await ceo.req('GET', `/api/players/${P2}`)).json!;
    expect(p2['identifierWarnings'][0]).toMatch(/discord/);
  });

  it('inventario ox_inventory con armas y lectura de identificadores auditada', async () => {
    const inv = (await ceo.req('GET', `/api/players/${P1}/inventory`)).json!;
    expect(inv['system']).toBe('ox_inventory');
    expect(inv['weapons'][0]).toMatchObject({ name: 'WEAPON_PISTOL', serial: 'TEST000001' });
    expect(inv['items'].find((i: { name: string }) => i.name === 'bandage').def.label).toBe('Venda');
    await ceo.req('GET', `/api/players/${P1}/identifiers`);
    const [rows] = await app.ctx.db.intranet.query("SELECT action FROM intranet_audit_logs WHERE entity_id = ? AND action = 'read.sensitive'", [P1]);
    expect((rows as unknown[]).length).toBeGreaterThan(0);
  });

  it('identifier inválido se rechaza (sin consultas libres)', async () => {
    expect((await ceo.req('GET', "/api/players/1' OR '1'='1")).status).toBe(400);
  });
});

describe('sanciones', () => {
  it('vista unificada conserva el origen y relaciona por identificadores verificados', async () => {
    const list = (await ceo.req('GET', '/api/sanctions?pageSize=50')).json!;
    const sources = new Set((list['items'] as { source: string }[]).map((s) => s.source));
    expect(sources).toEqual(new Set(['bm_bans', 'bans', 'ck_logs']));
    const hist = (await ceo.req('GET', `/api/players/${P2}/history`)).json!;
    expect(hist['sanctions'].map((s: { source_id: string }) => s.source_id)).toContain('BAN0001');
  });
  it('apelación y resolución por otro miembro', async () => {
    const mod = await login(app, await createUser(app, { grade: 30 }));
    const r = await mod.req('POST', '/api/sanctions/bm_bans/BAN0001/reviews', { kind: 'appeal', body: 'Apelación de prueba del jugador' });
    expect(r.status).toBe(200);
    expect((await mod.req('POST', `/api/sanctions/reviews/${r.json!['id']}/resolve`, { status: 'accepted', resolution: 'Sin permiso' })).status).toBe(403);
    expect((await ceo.req('POST', `/api/sanctions/reviews/${r.json!['id']}/resolve`, { status: 'rejected', resolution: 'Apelación rechazada' })).status).toBe(200);
  });
  it('evita duplicar un baneo activo', async () => {
    const r = await ceo.req('POST', '/api/sanctions/apply', { kind: 'ban', identifier: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa3', durationHours: 0, reason: 'Ya baneado' });
    expect(r.json!['error']).toBe('ALREADY_BANNED');
  });
});

describe('tickets y notificaciones', () => {
  it('flujo: reclamar, asignar (notifica), escalar, cerrar con motivo y reabrir', async () => {
    const mod = await createUser(app, { grade: 30 });
    expect((await ceo.req('POST', '/api/tickets/T-0001/claim')).status).toBe(200);
    expect((await ceo.req('POST', '/api/tickets/T-0001/assign', { userId: mod.id })).status).toBe(200);
    const cm = await login(app, mod);
    const notifs = (await cm.req('GET', '/api/notifications')).json!;
    expect(notifs['unread']).toBeGreaterThan(0);
    expect((await ceo.req('POST', '/api/tickets/T-0001/escalate', { reason: 'Requiere Head Staff' })).json!['level']).toBe(1);
    expect((await ceo.req('POST', '/api/tickets/T-0001/status', { status: 'closed' })).status).toBe(400);
    expect((await ceo.req('POST', '/api/tickets/T-0001/status', { status: 'closed', reason: 'Resuelto' })).status).toBe(200);
    expect((await ceo.req('POST', '/api/tickets/T-0001/status', { status: 'open' })).status).toBe(200);
    const d = (await ceo.req('GET', '/api/tickets/T-0001')).json!;
    expect(d['events'].map((e: { kind: string }) => e.kind)).toEqual(expect.arrayContaining(['assign', 'transfer', 'escalate', 'status', 'reopen']));
  });
  it('comunicado obligatorio con confirmación de lectura', async () => {
    const r = await ceo.req('POST', '/api/announcements', { title: 'Comunicado de prueba', body: 'Contenido obligatorio', priority: 'high', audience: 'all', requiresAck: true });
    const mod = await login(app, await createUser(app, { grade: 30 }));
    expect((await mod.req('GET', '/api/announcements/pending-ack')).json as unknown as unknown[]).toHaveLength(1);
    await mod.req('POST', `/api/announcements/${r.json!['id']}/read`, { acknowledge: true });
    expect((await mod.req('GET', '/api/announcements/pending-ack')).json as unknown as unknown[]).toHaveLength(0);
  });
  it('tareas: el asignado solo mueve su tarea (protección IDOR)', async () => {
    const mod = await createUser(app, { grade: 30 });
    const other = await login(app, await createUser(app, { grade: 30 }));
    const t = await ceo.req('POST', '/api/tasks', { title: 'Tarea de prueba', assigneeId: mod.id });
    const cm = await login(app, mod);
    expect((await other.req('PATCH', `/api/tasks/${t.json!['id']}`, { status: 'done' })).status).toBe(403);
    expect((await cm.req('PATCH', `/api/tasks/${t.json!['id']}`, { title: 'Cambio de título' })).status).toBe(403);
    expect((await cm.req('PATCH', `/api/tasks/${t.json!['id']}`, { status: 'in_progress' })).status).toBe(200);
  });
});
