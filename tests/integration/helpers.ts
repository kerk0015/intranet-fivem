import { randomBytes } from 'node:crypto';
import { generateTOTP } from '@oslojs/otp';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { DataCipher, hashPassword, sha256Hex, signBridge } from '../../packages/auth/src/index';
import { buildApp } from '../../apps/api/src/app';
import { loadConfig } from '../../apps/api/src/config';
import { MemoryKV } from '../../apps/api/src/lib/kv';
import { IT } from './env';

export const ORIGIN = 'http://localhost:3000';
export const BRIDGE_SECRET = 'b'.repeat(48);
const ENC_KEY = Buffer.alloc(32, 9).toString('base64');

export async function createTestApp(): Promise<FastifyInstance> {
  const cfg = loadConfig({
    NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: ORIGIN, COOKIE_SECURE: 'false',
    FIVEM_DB_HOST: IT.host, FIVEM_DB_PORT: String(IT.port), FIVEM_DB_NAME: IT.dbName, FIVEM_DB_READ_USER: IT.user, FIVEM_DB_READ_PASSWORD: IT.password,
    FIVEM_DB_WRITES_ENABLED: 'true', FIVEM_DB_WRITE_USER: IT.user, FIVEM_DB_WRITE_PASSWORD: IT.password,
    INTRANET_DB_HOST: IT.host, INTRANET_DB_PORT: String(IT.port), INTRANET_DB_NAME: IT.dbName, INTRANET_DB_USER: IT.user, INTRANET_DB_PASSWORD: IT.password,
    REDIS_REQUIRED: 'false', DATA_ENCRYPTION_KEY: ENC_KEY, IP_HASH_SECRET: 'i'.repeat(40), BRIDGE_SECRET,
  } as NodeJS.ProcessEnv);
  const app = await buildApp(cfg, { kv: new MemoryKV() });
  await app.ready();
  return app;
}

/** Cliente con jar de cookies y CSRF, sobre app.inject (sin abrir puertos). */
export class Client {
  cookies = new Map<string, string>();
  constructor(private app: FastifyInstance) {}
  private header() { return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '); }
  private absorb(res: LightMyRequestResponse) {
    for (const c of res.cookies) {
      if (c.value === '' || (c.expires && c.expires.getTime() < Date.now())) this.cookies.delete(c.name);
      else this.cookies.set(c.name, c.value);
    }
  }
  async req(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: unknown, opts: { csrf?: boolean; origin?: string } = {}) {
    if (method !== 'GET' && opts.csrf !== false && !this.cookies.has('intranet_csrf')) this.absorb(await this.app.inject({ method: 'GET', url: '/api/auth/csrf' }));
    const res = await this.app.inject({
      method, url, payload: body === undefined ? (method === 'GET' ? undefined : {}) : (body as object),
      headers: {
        cookie: this.header(), origin: opts.origin ?? ORIGIN,
        ...(method !== 'GET' && opts.csrf !== false ? { 'x-csrf-token': this.cookies.get('intranet_csrf') ?? '' } : {}),
      },
    });
    this.absorb(res);
    return { status: res.statusCode, json: res.body ? (JSON.parse(res.body) as Record<string, any>) : null, headers: res.headers };
  }
}

export interface TestUser { id: number; username: string; password: string; totpSecret: Uint8Array | null }

/** Crea una cuenta interna directamente en la base (equivalente a la incorporación por un administrador). */
export async function createUser(app: FastifyInstance, p: { grade: number; mfa?: boolean; mustChange?: boolean; bmAdminUserId?: number; discordId?: string }): Promise<TestUser> {
  const username = `u${randomBytes(4).toString('hex')}`;
  const password = `Clave-${randomBytes(6).toString('hex')}A1`;
  const secret = p.mfa ?? p.grade >= 80 ? new Uint8Array(randomBytes(20)) : null;
  const cipher = new DataCipher(ENC_KEY);
  const [res] = await app.ctx.db.intranet.execute(
    `INSERT INTO intranet_users (username, display_name, password_hash, must_change_password, base_grade, bm_admin_user_id, discord_id, totp_enabled, totp_secret_enc)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [username, `Usuario ${username}`, await hashPassword(password), p.mustChange ? 1 : 0, p.bmAdminUserId ? 0 : p.grade, p.bmAdminUserId ?? null, p.discordId ?? null,
      secret ? 1 : 0, secret ? cipher.encrypt(Buffer.from(secret).toString('base64')) : null],
  );
  return { id: (res as { insertId: number }).insertId, username, password, totpSecret: secret };
}

export async function login(app: FastifyInstance, u: TestUser): Promise<Client> {
  const c = new Client(app);
  const r = await c.req('POST', '/api/auth/login', { username: u.username, password: u.password });
  if (r.status !== 200) throw new Error(`login ${r.status} ${JSON.stringify(r.json)}`);
  if (r.json!['mfaRequired']) {
    const v = await c.req('POST', '/api/auth/mfa/verify', { code: generateTOTP(u.totpSecret!, 30, 6) });
    if (v.status !== 200) throw new Error(`mfa ${v.status} ${JSON.stringify(v.json)}`);
  }
  return c;
}

/** Solicitud firmada como el recurso intranet_bridge. */
export async function bridge(app: FastifyInstance, path: string, body: unknown, opts: { nonce?: string; secret?: string; tamper?: boolean; ts?: number } = {}) {
  const raw = JSON.stringify(body);
  const ts = String(opts.ts ?? Math.floor(Date.now() / 1000));
  const nonce = opts.nonce ?? randomBytes(12).toString('hex');
  const full = `/api/bridge${path}`;
  const sig = signBridge(opts.secret ?? BRIDGE_SECRET, { timestamp: ts, nonce, method: 'POST', path: full, bodySha256: sha256Hex(raw) });
  const res = await app.inject({ method: 'POST', url: full, payload: opts.tamper ? raw.replace(/\d/, '9') : raw, headers: { 'content-type': 'application/json', 'x-bridge-id': 'main', 'x-bridge-timestamp': ts, 'x-bridge-nonce': nonce, 'x-bridge-signature': sig } });
  return { status: res.statusCode, json: JSON.parse(res.body) as Record<string, any> };
}

export const P1 = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1';
export const P2 = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2';
