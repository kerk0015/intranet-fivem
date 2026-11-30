import type { Pool } from '@intranet/database';
import type { DataCipher } from '@intranet/auth';
import type { FastifyBaseLogger } from 'fastify';
import type { AppConfig } from '../config.js';
import type { KV } from './kv.js';
import type { GeoIp } from './geoip.js';

export interface Realtime {
  toUser(userId: number, event: string, payload: unknown): void;
  toPermission(permission: string, event: string, payload: unknown): void;
  broadcast(event: string, payload: unknown): void;
  disconnectUser(userId: number, reason: string): void;
}

export interface AppContext {
  cfg: AppConfig;
  db: {
    /** Solo lectura sobre la base de FiveM. */
    fivem: Pool;
    /** Escritura acotada sobre FiveM (null si FIVEM_DB_WRITES_ENABLED=false). */
    fivemWrite: Pool | null;
    /** Tablas intranet_*. */
    intranet: Pool;
  };
  kv: KV;
  cipher: DataCipher;
  geo: GeoIp;
  log: FastifyBaseLogger;
  realtime: Realtime;
  startedAt: Date;
}
