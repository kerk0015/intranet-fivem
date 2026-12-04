import { randomUUID } from 'node:crypto';
import { sha256Hex } from '@intranet/auth';
import type { RowDataPacket } from '@intranet/database';
import type { AppContext } from './context.js';

export interface AuditEntry {
  actorUserId: number | null;
  actorLabel?: string | null;
  action: string;
  module: string;
  entityType?: string | null;
  entityId?: string | number | null;
  reason?: string | null;
  status?: 'success' | 'failure' | 'denied';
  before?: unknown;
  after?: unknown;
  correlationId?: string | null;
  ipMasked?: string | null;
}

const SENSITIVE_KEYS = /pass(word)?|secret|token|totp|pincode|pin$|hash|ip_enc|recovery/i;

/** Elimina claves sensibles antes de guardar valores anteriores/posteriores. */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = SENSITIVE_KEYS.test(k) ? '[redactado]' : redact(v);
    return out;
  }
  return value;
}

export function auditHash(prev: string | null, payload: Record<string, unknown>): string {
  return sha256Hex(`${prev ?? 'GENESIS'}|${JSON.stringify(payload)}`);
}

/**
 * Inserta un registro de auditoría encadenado (hash del registro anterior).
 * La tabla es inmutable (triggers) y la cadena permite detectar manipulaciones directas en la BD.
 */
export async function writeAudit(ctx: AppContext, e: AuditEntry): Promise<string> {
  const uuid = randomUUID();
  const before = e.before === undefined ? null : JSON.stringify(redact(e.before));
  const after = e.after === undefined ? null : JSON.stringify(redact(e.after));
  const createdAt = new Date();
  const payload = {
    uuid, actor: e.actorUserId, action: e.action, module: e.module, entityType: e.entityType ?? null,
    entityId: e.entityId === undefined || e.entityId === null ? null : String(e.entityId), reason: e.reason ?? null,
    status: e.status ?? 'success', before, after, correlationId: e.correlationId ?? null, createdAt: createdAt.toISOString(),
  };
  try {
    // La cadena de hashes exige un orden total. `SELECT … FOR UPDATE` sobre la última fila provocaba deadlocks
    // (bloqueos de hueco de InnoDB) con escrituras concurrentes: se serializa con un bloqueo con nombre de MariaDB,
    // válido entre varias instancias de la API, y se reintenta ante un deadlock residual.
    const conn = await ctx.db.intranet.getConnection();
    try {
      const [lk] = await conn.query<RowDataPacket[]>("SELECT GET_LOCK('intranet_audit_chain', 10) AS l");
      if (Number(lk[0]?.['l']) !== 1) throw new Error('No se obtuvo el bloqueo de la cadena de auditoría');
      try {
        for (let attempt = 1; ; attempt++) {
          try {
            await conn.beginTransaction();
            const [rows] = await conn.query<RowDataPacket[]>('SELECT hash FROM intranet_audit_logs ORDER BY id DESC LIMIT 1');
            const prev = rows[0] ? String(rows[0]['hash']) : null;
            const hash = auditHash(prev, payload);
            await conn.execute(
              `INSERT INTO intranet_audit_logs (uuid, actor_user_id, actor_label, action, module, entity_type, entity_id, reason, status,
                before_data, after_data, correlation_id, ip_masked, created_at, prev_hash, hash)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
              [uuid, e.actorUserId, e.actorLabel ?? null, e.action, e.module, payload.entityType, payload.entityId, payload.reason,
                payload.status, before, after, payload.correlationId, e.ipMasked ?? null, createdAt, prev, hash],
            );
            await conn.commit();
            break;
          } catch (err) {
            await conn.rollback().catch(() => undefined);
            if ((err as { errno?: number }).errno === 1213 && attempt < 3) continue;
            throw err;
          }
        }
      } finally {
        await conn.query("SELECT RELEASE_LOCK('intranet_audit_chain')").catch(() => undefined);
      }
    } finally {
      conn.release();
    }
    ctx.realtime.toPermission('activity.view', 'activity:new', {
      module: e.module, action: e.action, actor: e.actorLabel ?? null, createdAt: createdAt.toISOString(),
    });
  } catch (err) {
    // La auditoría nunca debe perderse silenciosamente: se registra en el log de la aplicación.
    ctx.log.error({ err, audit: { ...payload, before: undefined, after: undefined } }, 'Fallo al escribir auditoría');
    throw err;
  }
  return uuid;
}
