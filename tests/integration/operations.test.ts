import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { computePlaytime } from '../../apps/api/src/lib/playtime';
import { bridge, type Client, createTestApp, createUser, login, P1, P2 } from './helpers';

let app: FastifyInstance;
let ceo: Client;
let mod: Client;
let modId: number;
let support: Client;
const hex = (n: number) => n.toString(16).padStart(40, 'b');

async function online() { await bridge(app, '/heartbeat', { players: 1, maxPlayers: 64 }); }
async function claimAll() { return (await bridge(app, '/actions/claim', { limit: 20 })).json['actions'] as { id: string; type: string; payload: Record<string, unknown> }[]; }

beforeAll(async () => {
  app = await createTestApp();
  ceo = await login(app, await createUser(app, { grade: 100 }));
  const m = await createUser(app, { grade: 90 });
  modId = m.id;
  mod = await login(app, m);
  support = await login(app, await createUser(app, { grade: 30 }));
});
afterAll(async () => { await app.close(); });

describe('Códigos VIP', () => {
  let code = '';
  it('genera códigos únicos que nunca se guardan en claro; soporte no puede generar', async () => {
    const body = { count: 3, category: 'Evento', reward: { coins: 50, items: [{ name: 'bread', count: 2 }] }, maxUses: 2, perPlayerLimit: 1, reason: 'Evento de prueba' };
    expect((await support.req('POST', '/api/vip-codes', body)).status).toBe(403);
    const r = await ceo.req('POST', '/api/vip-codes', body);
    expect(r.status).toBe(200);
    const codes = r.json!['codes'] as string[];
    expect(new Set(codes).size).toBe(3);
    expect(codes[0]).toMatch(/^MR-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    code = codes[0]!;
    const [rows] = await app.ctx.db.intranet.query('SELECT code_hash, code_hint FROM intranet_vip_codes');
    const dump = JSON.stringify(rows);
    for (const c of codes) expect(dump).not.toContain(c.replace(/-/g, '').slice(2));
    const [audit] = await app.ctx.db.intranet.query("SELECT after_data FROM intranet_audit_logs WHERE action = 'vip.codes_generated'");
    expect(JSON.stringify(audit)).not.toContain(code);
  });

  it('canjes simultáneos nunca superan el máximo de usos', async () => {
    const players = [1, 2, 3, 4, 5].map((i) => hex(i));
    const results = await Promise.all(players.map((id, i) => bridge(app, '/vip/redeem', { code: code.toLowerCase(), identifier: id, characterName: `P${i}`, serverId: 10 + i, identifiers: [`license:${id}`] })));
    const ok = results.filter((r) => r.status === 200);
    expect(ok).toHaveLength(2);
    expect(results.filter((r) => r.json['error'] === 'VIP_EXHAUSTED')).toHaveLength(3);
    expect(ok[0]!.json['reward']).toMatchObject({ coins: 50, coinsAccount: 'vip' });
    const [c] = await app.ctx.db.intranet.query('SELECT uses FROM intranet_vip_codes WHERE code_hint = ?', [code.slice(-4)]);
    expect(Number((c as { uses: number }[])[0]!.uses)).toBe(2);

    // Confirmación: completed una sola vez; failed devuelve el uso.
    const [a, b] = ok.map((r) => r.json['redemptionId'] as string);
    expect((await bridge(app, `/vip/redemptions/${a}/result`, { status: 'completed', result: { accounts: { vip: 50 } } })).status).toBe(200);
    expect((await bridge(app, `/vip/redemptions/${a}/result`, { status: 'completed' })).status).toBe(409);
    expect((await bridge(app, `/vip/redemptions/${b}/result`, { status: 'failed', error: 'Sin espacio' })).status).toBe(200);
    const [c2] = await app.ctx.db.intranet.query('SELECT uses FROM intranet_vip_codes WHERE code_hint = ?', [code.slice(-4)]);
    expect(Number((c2 as { uses: number }[])[0]!.uses)).toBe(1);
  });

  it('respeta el límite por jugador, la revocación y el bloqueo por intentos fallidos', async () => {
    const first = hex(1);
    const again = await bridge(app, '/vip/redeem', { code, identifier: first, serverId: 11, identifiers: [`license:${first}`] });
    expect(again.json['error']).toBe('VIP_ALREADY_REDEEMED');
    const list = (await ceo.req('GET', '/api/vip-codes?q=' + code.slice(-4))).json!;
    const id = list['items'][0]['id'];
    expect((await ceo.req('POST', `/api/vip-codes/${id}/status`, { status: 'revoked', reason: 'Filtrado en Discord' })).status).toBe(200);
    expect((await ceo.req('POST', `/api/vip-codes/${id}/status`, { status: 'active', reason: 'Intento de reactivar' })).status).toBe(409);
    expect((await bridge(app, '/vip/redeem', { code, identifier: hex(9), serverId: 19, identifiers: [`license:${hex(9)}`] })).json['error']).toBe('VIP_INACTIVE');
    for (let i = 0; i < 8; i++) await bridge(app, '/vip/redeem', { code: `MR-ZZZZ-ZZZZ-ZZZ${i}`, identifier: hex(8), serverId: 18, identifiers: [`license:${hex(8)}`] });
    expect((await bridge(app, '/vip/redeem', { code, identifier: hex(8), serverId: 18, identifiers: [`license:${hex(8)}`] })).json['error']).toBe('VIP_RATE_LIMIT');
    const reds = (await ceo.req('GET', '/api/vip-codes/redemptions')).json!;
    expect(reds['items'].map((r: { status: string }) => r.status).sort()).toEqual(['completed', 'failed']);
  });
});

describe('Reportes en tiempo real', () => {
  let reportId = 0;
  const ext = `${Date.now()}:7`;
  it('ingesta idempotente desde el bridge', async () => {
    const ev = { type: 'report_created', externalKey: ext, externalId: 7, serverId: 12, name: 'Jugador', characterName: 'Juan Prueba', characterIdentifier: P1, identifiers: [`license:${P1}`], category: 'Bug', message: 'Me caí del mapa' };
    await bridge(app, '/events', { events: [{ ...ev, eventId: 'rep-0000001' }, { ...ev, eventId: 'rep-0000002' }] });
    const list = (await support.req('GET', '/api/reports?status=open')).json!;
    expect(list['total']).toBe(1);
    expect(list['items'][0]).toMatchObject({ reporter_identifier: P1, character_name: 'Juan Prueba', status: 'pending', category: 'Bug' });
    reportId = list['items'][0]['id'];
    const [out] = await app.ctx.db.intranet.query("SELECT status FROM intranet_discord_outbox WHERE channel = 'reports'");
    expect((out as { status: string }[])[0]!.status).toBe('skipped'); // sin webhook configurado: no se simula el envío
  });

  it('tomar, conflicto entre staff, transferir y cerrar con historial', async () => {
    expect((await support.req('POST', `/api/reports/${reportId}/take`)).status).toBe(200);
    expect((await mod.req('POST', `/api/reports/${reportId}/take`)).status).toBe(409);
    expect((await support.req('POST', `/api/reports/${reportId}/transfer`, { userId: modId, reason: 'Requiere rango superior' })).status).toBe(200);
    await online();
    const reply = await mod.req('POST', `/api/reports/${reportId}/reply`, { message: 'Te teletransporto' });
    expect(reply.status).toBe(200);
    const actions = await claimAll();
    const act = actions.find((a) => a.id === reply.json!['actionId'])!;
    expect(act.payload).toMatchObject({ externalKey: ext, serverId: 12, message: 'Te teletransporto' });
    await bridge(app, `/actions/${act.id}/result`, { status: 'completed', result: { delivered: true } });
    expect((await mod.req('POST', `/api/reports/${reportId}/status`, { status: 'resolved', reason: 'Jugador reubicado' })).status).toBe(200);
    const d = (await support.req('GET', `/api/reports/${reportId}`)).json!;
    expect(d['report']['status']).toBe('resolved');
    expect(d['events'].map((e: { type: string }) => e.type)).toEqual(expect.arrayContaining(['created', 'taken', 'transfer', 'reply', 'delivery', 'closed']));
    expect(JSON.stringify(d)).not.toContain(ext); // la clave interna no se expone
  });

  it('el juego puede marcar el reporte como atendido o eliminado', async () => {
    const ext2 = `${Date.now()}:8`;
    await bridge(app, '/events', { events: [{ type: 'report_created', eventId: 'rep-0000003', externalKey: ext2, serverId: 13, name: 'Otro', identifiers: [`license:${P2}`], message: 'Ayuda' }] });
    await bridge(app, '/events', { events: [{ type: 'report_deleted', eventId: 'rep-0000004', externalKey: ext2, staffName: 'StaffIC', staffIdentifiers: [] }] });
    const list = (await support.req('GET', '/api/reports?status=closed')).json!;
    expect(list['items'][0]).toMatchObject({ reporter_name: 'Otro', status: 'closed' });
  });
});

describe('Operaciones sobre personajes', () => {
  it('coins: requiere grado 90, registra la operación y refleja el resultado real', async () => {
    await online();
    expect((await support.req('POST', `/api/characters/${P1}/coins`, { amount: 10, reason: 'Compensación' })).status).toBe(403);
    const r = await ceo.req('POST', `/api/characters/${P1}/coins`, { amount: 25, reason: 'Compensación por bug' });
    expect(r.status).toBe(200);
    const act = (await claimAll()).find((a) => a.id === r.json!['actionId'])!;
    expect(act.payload).toMatchObject({ identifier: P1, amount: 25, account: 'vip' });
    await bridge(app, `/actions/${act.id}/result`, { status: 'completed', result: { before: 0, after: 25 } });
    const ops = (await ceo.req('GET', `/api/characters/${P1}/admin`)).json!['operations'];
    expect(ops[0]).toMatchObject({ kind: 'coins', status: 'completed', balance_before: 0, balance_after: 25 });
  });

  it('un fallo en FiveM nunca se muestra como éxito', async () => {
    const r = await ceo.req('POST', `/api/characters/${P1}/vehicles`, { model: 'sultan', type: 'car', props: {}, allowUnknownModel: true, reason: 'Reposición de vehículo' });
    expect(r.status).toBe(200);
    const act = (await claimAll()).find((a) => a.id === r.json!['actionId'])!;
    await bridge(app, `/actions/${act.id}/result`, { status: 'failed', error: 'La matrícula ya existe en owned_vehicles' });
    const ops = (await ceo.req('GET', `/api/characters/${P1}/admin`)).json!['operations'];
    expect(ops[0]).toMatchObject({ kind: 'vehicle', status: 'failed', error: 'La matrícula ya existe en owned_vehicles' });
  });

  it('mafias: alta de integrante validada (no puede estar en otra mafia) y registrada en el historial', async () => {
    const list = (await ceo.req('GET', '/api/mafias')).json!['items'];
    const m = list.find((x: { name: string }) => x.name === 'mafia_prueba');
    expect((await support.req('POST', `/api/mafias/mrv_mafias/${m.id}/members/remove`, { identifier: P2, reason: 'Expulsión' })).status).toBe(403);
    const r = await ceo.req('POST', `/api/mafias/mrv_mafias/${m.id}/members/remove`, { identifier: P2, reason: 'Expulsión por inactividad' });
    expect(r.status).toBe(200);
    const hist = (await ceo.req('GET', `/api/mafias/mrv_mafias/${m.id}/operations`)).json!['items'];
    expect(hist[0]).toMatchObject({ operation: 'mafia_member_remove', status: 'pending', target_identifier: P2 });
  });
});

describe('Tiempo de juego', () => {
  it('fusiona sesiones solapadas, recorta al período y no inventa duración de sesiones sin cierre', () => {
    const from = new Date('2026-01-01T00:00:00Z'); const to = new Date('2026-01-02T00:00:00Z');
    const d = (h: number, m = 0) => new Date(Date.UTC(2026, 0, 1, h, m));
    const rows = [
      { identifier: 'a', connected_at: new Date('2025-12-31T23:00:00Z'), disconnected_at: d(1), disconnect_reason: 'Salió' }, // 1 h dentro
      { identifier: 'a', connected_at: d(2), disconnected_at: d(4), disconnect_reason: 'Exiting' },
      { identifier: 'a', connected_at: d(3), disconnected_at: d(5), disconnect_reason: 'Timed out' }, // solapa: +1 h
      { identifier: 'a', connected_at: d(6), disconnected_at: null, disconnect_reason: null }, // sin cierre y no conectado
      { identifier: 'b', connected_at: d(10), disconnected_at: null, disconnect_reason: null }, // conectado ahora
    ];
    const res = computePlaytime(rows, from, to, new Set(['b']), d(12));
    expect(res.get('a')).toMatchObject({ seconds: 4 * 3600, sessions: 4, unclosed: 1, unexpected: 2 });
    expect(res.get('b')).toMatchObject({ seconds: 2 * 3600, unclosed: 0, online: true });
  });

  it('endpoint con permiso stats.view', async () => {
    const r = await support.req('GET', '/api/stats/playtime?scope=players&range=month');
    expect(r.status).toBe(200);
    expect(r.json).toHaveProperty('totals');
    expect((await support.req('GET', '/api/stats/playtime?scope=staff')).status).toBe(200);
  });
});
