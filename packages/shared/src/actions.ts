import { z } from 'zod';

/**
 * Acciones que la intranet puede solicitar al recurso `intranet_bridge`.
 * Lista cerrada: NO existe ninguna acción de consola arbitraria ni SQL libre.
 * `adminPermission` es la clave de `admin_permissions.permission` exigida al grado del Staff.
 */
export const BRIDGE_ACTIONS = {
  kick: { label: 'Expulsar del servidor', adminPermission: 'kick', minGrade: 30 },
  warn: { label: 'Advertir', adminPermission: 'warn', minGrade: 30 },
  message: { label: 'Enviar mensaje privado', adminPermission: null, minGrade: 30 },
  setjob: { label: 'Cambiar trabajo', adminPermission: 'setjob', minGrade: 50 },
  revive: { label: 'Revivir', adminPermission: null, minGrade: 50 },
  freeze: { label: 'Congelar', adminPermission: 'freeze', minGrade: 80 },
  unfreeze: { label: 'Descongelar', adminPermission: 'unfreeze', minGrade: 80 },
  refresh_player: { label: 'Actualizar datos en vivo', adminPermission: null, minGrade: 30 },
  ban: { label: 'Banear (recurso de baneos configurado)', adminPermission: 'ban', minGrade: 50 },
  unban: { label: 'Revocar baneo (recurso de baneos configurado)', adminPermission: 'unban', minGrade: 50 },
} as const;

export type BridgeActionType = keyof typeof BRIDGE_ACTIONS;
export const ACTION_STATUSES = ['pending', 'executing', 'completed', 'failed', 'expired'] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number];

const serverId = z.number().int().positive().max(65535);
const reason = z.string().trim().min(3).max(500);

export const bridgeActionPayloadSchemas = {
  kick: z.object({ serverId, reason }),
  warn: z.object({ serverId, reason }),
  message: z.object({ serverId, message: z.string().trim().min(1).max(300) }),
  setjob: z.object({ serverId, job: z.string().regex(/^[a-z0-9_]{1,64}$/), grade: z.number().int().min(0).max(100), slot: z.enum(['job', 'job2']).default('job') }),
  revive: z.object({ serverId }),
  freeze: z.object({ serverId }),
  unfreeze: z.object({ serverId }),
  refresh_player: z.object({ serverId }),
  ban: z.object({ identifier: z.string().regex(/^[0-9a-f]{40}$/), serverId: serverId.optional(), reason, durationHours: z.number().int().min(0).max(87600) }),
  unban: z.object({ source: z.enum(['bm_bans', 'fivem_bans', 'bans']), banId: z.string().min(1).max(40), reason }),
} satisfies Record<BridgeActionType, z.ZodTypeAny>;
