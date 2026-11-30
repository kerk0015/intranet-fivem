import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createUser, login } from './helpers';

let app: FastifyInstance;
beforeAll(async () => { app = await createTestApp(); });
afterAll(async () => { await app.close(); });

describe('permisos por rango (verificados en el backend)', () => {
  it('moderador: lectura permitida, gestión y Dirección denegadas', async () => {
    const c = await login(app, await createUser(app, { grade: 30 }));
    expect((await c.req('GET', '/api/players')).status).toBe(200);
    expect((await c.req('GET', '/api/settings')).status).toBe(403);
    expect((await c.req('GET', '/api/approvals')).status).toBe(403);
    expect((await c.req('GET', '/api/players/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1/inventory')).status).toBe(403);
    expect((await c.req('POST', '/api/staff', { username: 'x', displayName: 'x', grade: 30, reason: 'intento' })).status).toBe(403);
    const me = (await c.req('GET', '/api/auth/me')).json!;
    expect(JSON.stringify(me['navigation'])).not.toContain('/direccion');
  });

  it('acceso exclusivo del CEO al panel y la configuración', async () => {
    const coo = await login(app, await createUser(app, { grade: 90 }));
    const ceo = await login(app, await createUser(app, { grade: 100 }));
    expect((await coo.req('GET', '/api/approvals')).status).toBe(403);
    expect((await coo.req('PUT', '/api/settings/security.lockout_minutes', { value: 30, reason: 'Prueba de cambio' })).status).toBe(403);
    expect((await ceo.req('GET', '/api/approvals')).status).toBe(200);
    expect((await ceo.req('PUT', '/api/settings/security.lockout_minutes', { value: 20, reason: 'Prueba de cambio' })).status).toBe(200);
    expect((await ceo.req('PUT', '/api/settings/security.require_mfa_min_grade', { value: 90, reason: 'Intento de relajar 2FA' })).status).toBe(400);
  });

  it('el rol CEO no puede perder permisos y nadie asigna permisos exclusivos del CEO', async () => {
    const ceo = await login(app, await createUser(app, { grade: 100 }));
    const ranks = (await ceo.req('GET', '/api/ranks')).json!;
    const ceoRole = (ranks['roles'] as { id: number; grade: number }[]).find((r) => r.grade === 100)!;
    const coo = (ranks['roles'] as { id: number; grade: number }[]).find((r) => r.grade === 90)!;
    expect((await ceo.req('PUT', `/api/ranks/${ceoRole.id}/permissions`, { permissions: [], reason: 'Intento indebido' })).status).toBe(403);
    expect((await ceo.req('PUT', `/api/ranks/${coo.id}/permissions`, { permissions: ['ceo.panel'], reason: 'Intento indebido' })).status).toBe(400);
  });
});

describe('protección contra escalamiento de privilegios', () => {
  it('un Head Staff no puede ascenderse ni ascender a su mismo nivel', async () => {
    const head = await createUser(app, { grade: 80 });
    const c = await login(app, head);
    const mod = await createUser(app, { grade: 30 });
    expect((await c.req('POST', `/api/staff/${head.id}/promote`, { newGrade: 90, reason: 'Autoascenso' })).json!['error']).toBe('SELF_MODIFICATION');
    expect((await c.req('POST', `/api/staff/${mod.id}/promote`, { newGrade: 80, reason: 'Ascenso a par' })).json!['error']).toBe('GRADE_ABOVE_ACTOR');
    expect((await c.req('POST', `/api/staff/${mod.id}/promote`, { newGrade: 50, reason: 'Ascenso válido' })).json!['status']).toBe('done');
    const peer = await createUser(app, { grade: 80 });
    expect((await c.req('POST', `/api/staff/${peer.id}/warn`, { reason: 'Advertencia a par' })).json!['error']).toBe('HIERARCHY');
  });

  it('no se pueden conceder permisos que el actor no posee', async () => {
    const head = await login(app, await createUser(app, { grade: 80 }));
    const mod = await createUser(app, { grade: 30 });
    expect((await head.req('PUT', `/api/staff/${mod.id}/permissions`, { overrides: [{ permission: 'settings.manage', effect: 'allow' }], reason: 'Intento de escalar' })).status).toBe(403);
  });

  it('acciones de un CEO sobre otro CEO requieren aprobación de un tercero', async () => {
    const a = await createUser(app, { grade: 100 });
    const b = await createUser(app, { grade: 100 });
    const c = await createUser(app, { grade: 100 });
    const ca = await login(app, a);
    const r = await ca.req('POST', `/api/staff/${b.id}/demote`, { newGrade: 90, reason: 'Reorganización de Dirección' });
    expect(r.json!['status']).toBe('pending_approval');
    const approvalId = r.json!['approvalId'];
    expect((await ca.req('POST', `/api/approvals/${approvalId}/resolve`, { approve: true, note: 'Autoaprobación' })).status).toBe(403);
    const cb = await login(app, b);
    expect((await cb.req('POST', `/api/approvals/${approvalId}/resolve`, { approve: true, note: 'Me afecta' })).status).toBe(403);
    const cc = await login(app, c);
    expect((await cc.req('POST', `/api/approvals/${approvalId}/resolve`, { approve: true, note: 'Aprobado por tercer CEO' })).json!['status']).toBe('approved');
    const [rows] = await app.ctx.db.intranet.query('SELECT base_grade FROM intranet_users WHERE id = ?', [b.id]);
    expect((rows as { base_grade: number }[])[0]!.base_grade).toBe(90);
  });

  it('la destitución revoca el acceso de forma inmediata', async () => {
    const ceo = await login(app, await createUser(app, { grade: 100 }));
    const mod = await createUser(app, { grade: 30 });
    const cm = await login(app, mod);
    expect((await cm.req('GET', '/api/players')).status).toBe(200);
    expect((await ceo.req('POST', `/api/staff/${mod.id}/dismiss`, { reason: 'Destitución de prueba' })).json!['status']).toBe('done');
    expect((await cm.req('GET', '/api/players')).status).toBe(401);
    const [h] = await app.ctx.db.intranet.query("SELECT action FROM intranet_staff_history WHERE user_id = ?", [mod.id]);
    expect((h as { action: string }[]).map((x) => x.action)).toContain('dismiss');
  });

  it('cuentas vinculadas a bm_admin_users: el ascenso escribe en FiveM solo con escritura habilitada', async () => {
    const ceo = await login(app, await createUser(app, { grade: 100 }));
    const linked = await createUser(app, { grade: 0, bmAdminUserId: 13 });
    expect((await ceo.req('POST', `/api/staff/${linked.id}/promote`, { newGrade: 80, reason: 'Ascenso vinculado' })).json!['status']).toBe('done');
    const [r] = await app.ctx.db.fivem.query('SELECT grade FROM bm_admin_users WHERE id = 13');
    expect((r as { grade: number }[])[0]!.grade).toBe(80);
  });
});
