import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Client, createTestApp, createUser, login } from './helpers';

/** Rendimiento de consultas: 5.000 personajes sintéticos (umbral generoso para entornos de CI). */
let app: FastifyInstance;
let ceo: Client;
beforeAll(async () => {
  app = await createTestApp();
  const rows = Array.from({ length: 5000 }, (_, i) => {
    const id = `e${(i + 1).toString(16).padStart(39, '0')}`;
    return [id, '{"money":1,"bank":2,"black_money":0,"vip":0}', i % 3 === 0 ? 'police' : 'unemployed', i % 30, `Perf${i}`, `Test${i}`, `[{"slot":1,"name":"bread","count":${i % 5}}]`];
  });
  for (let i = 0; i < rows.length; i += 1000) {
    await app.ctx.db.fivem.query('INSERT IGNORE INTO users (identifier, accounts, job, job_grade, firstname, lastname, inventory) VALUES ?', [rows.slice(i, i + 1000)]);
  }
  ceo = await login(app, await createUser(app, { grade: 100 }));
}, 60_000);
afterAll(async () => { await app.close(); });

async function timed(c: Client, url: string) {
  const t = performance.now();
  const r = await c.req('GET', url);
  return { ms: performance.now() - t, r };
}

describe('rendimiento de consultas SQL', () => {
  it('directorio paginado y búsqueda en el servidor', async () => {
    const list = await timed(ceo, '/api/players?pageSize=25&page=50&sort=name&dir=asc');
    expect(list.r.json!['items']).toHaveLength(25);
    expect(list.r.json!['total']).toBeGreaterThanOrEqual(5000);
    expect(list.ms).toBeLessThan(1500);
    const search = await timed(ceo, '/api/players?q=Perf4321');
    expect(search.r.json!['items'][0]['name']).toBe('Perf4321 Test4321');
    expect(search.ms).toBeLessThan(1500);
    const pk = await timed(ceo, `/api/players/e${(4322).toString(16).padStart(39, '0')}`);
    expect(pk.r.status).toBe(200);
    expect(pk.ms).toBeLessThan(800);
  });
  it('agregados de dashboard y economía', async () => {
    expect((await timed(ceo, '/api/dashboard/summary')).ms).toBeLessThan(2000);
    const eco = await timed(ceo, '/api/economy');
    expect(Number(eco.r.json!['totals']['bank'])).toBeGreaterThanOrEqual(10000);
    expect(eco.ms).toBeLessThan(2000);
  });
  it('la consulta por identifier usa la clave primaria', async () => {
    const [plan] = await app.ctx.db.fivem.query('EXPLAIN SELECT identifier FROM users WHERE identifier = ?', [`e${(4322).toString(16).padStart(39, '0')}`]);
    expect((plan as { key: string | null }[])[0]!.key).toBe('PRIMARY');
  });
});
