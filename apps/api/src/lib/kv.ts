import { Redis } from 'ioredis';

/**
 * Almacén clave-valor para caché, nonces anti-replay y estado en vivo de FiveM.
 * En producción usa Redis; en tests (REDIS_REQUIRED=false sin Redis) cae a memoria.
 */
export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  /** SET NX: devuelve true si la clave no existía. */
  setNx(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  del(key: string): Promise<void>;
  incr(key: string, ttlSeconds: number): Promise<number>;
  hset(key: string, field: string, value: string): Promise<void>;
  hdel(key: string, field: string): Promise<void>;
  hgetall(key: string): Promise<Record<string, string>>;
  publish(channel: string, message: string): Promise<void>;
  ping(): Promise<boolean>;
  readonly kind: 'redis' | 'memory';
  redis?: Redis;
}

export class MemoryKV implements KV {
  readonly kind = 'memory' as const;
  private store = new Map<string, { v: string; exp: number | null }>();
  private hashes = new Map<string, Map<string, string>>();
  private alive(key: string) {
    const e = this.store.get(key);
    if (!e) return null;
    if (e.exp !== null && e.exp < Date.now()) {
      this.store.delete(key);
      return null;
    }
    return e;
  }
  async get(key: string) { return this.alive(key)?.v ?? null; }
  async set(key: string, value: string, ttl?: number) { this.store.set(key, { v: value, exp: ttl ? Date.now() + ttl * 1000 : null }); }
  async setNx(key: string, value: string, ttl: number) {
    if (this.alive(key)) return false;
    await this.set(key, value, ttl);
    return true;
  }
  async del(key: string) { this.store.delete(key); this.hashes.delete(key); }
  async incr(key: string, ttl: number) {
    const cur = Number((await this.get(key)) ?? '0') + 1;
    const e = this.alive(key);
    this.store.set(key, { v: String(cur), exp: e?.exp ?? Date.now() + ttl * 1000 });
    return cur;
  }
  async hset(key: string, field: string, value: string) {
    if (!this.hashes.has(key)) this.hashes.set(key, new Map());
    this.hashes.get(key)!.set(field, value);
  }
  async hdel(key: string, field: string) { this.hashes.get(key)?.delete(field); }
  async hgetall(key: string) { return Object.fromEntries(this.hashes.get(key) ?? []); }
  async publish() {}
  async ping() { return true; }
}

export class RedisKV implements KV {
  readonly kind = 'redis' as const;
  constructor(public readonly redis: Redis) {}
  async get(key: string) { return this.redis.get(key); }
  async set(key: string, value: string, ttl?: number) {
    if (ttl) await this.redis.set(key, value, 'EX', ttl);
    else await this.redis.set(key, value);
  }
  async setNx(key: string, value: string, ttl: number) { return (await this.redis.set(key, value, 'EX', ttl, 'NX')) === 'OK'; }
  async del(key: string) { await this.redis.del(key); }
  async incr(key: string, ttl: number) {
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, ttl);
    return n;
  }
  async hset(key: string, field: string, value: string) { await this.redis.hset(key, field, value); }
  async hdel(key: string, field: string) { await this.redis.hdel(key, field); }
  async hgetall(key: string) { return this.redis.hgetall(key); }
  async publish(channel: string, message: string) { await this.redis.publish(channel, message); }
  async ping() {
    try { return (await this.redis.ping()) === 'PONG'; } catch { return false; }
  }
}

export async function createKV(url: string, required: boolean): Promise<KV> {
  const redis = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 2, enableOfflineQueue: false });
  // Sin manejador, ioredis emite 'error' no controlado en cada reintento de reconexión.
  redis.on('error', (e: Error) => { if (required) process.stderr.write(`[redis] ${e.message}\n`); });
  try {
    await redis.connect();
    return new RedisKV(redis);
  } catch (e) {
    redis.disconnect();
    if (required) throw new Error(`No se pudo conectar a Redis (${url}): ${(e as Error).message}`, { cause: e });
    return new MemoryKV();
  }
}
