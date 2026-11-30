import type { FastifyRequest } from 'fastify';
import { writeAudit, type AuditEntry } from './audit.js';
import { clientIp } from './ip.js';
import { maskIp } from '@intranet/shared';

/** Auditoría con los datos del actor y la correlación de la solicitud. */
export function audit(req: FastifyRequest, e: Omit<AuditEntry, 'actorUserId' | 'actorLabel' | 'correlationId' | 'ipMasked'>): Promise<string> {
  return writeAudit(req.server.ctx, {
    ...e,
    actorUserId: req.principal?.userId ?? null,
    actorLabel: req.principal?.displayName ?? null,
    correlationId: req.correlationId,
    ipMasked: maskIp(clientIp(req)),
  });
}

/** Registra la consulta de información sensible (deduplicada 10 min por usuario/entidad). */
export async function auditSensitiveRead(req: FastifyRequest, module: string, entityType: string, entityId: string): Promise<void> {
  const key = `audit:read:${req.principal?.userId}:${module}:${entityType}:${entityId}`;
  if (!(await req.server.ctx.kv.setNx(key, '1', 600))) return;
  await audit(req, { action: 'read.sensitive', module, entityType, entityId });
}
