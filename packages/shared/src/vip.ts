import { z } from 'zod';
import { vehicleModelSchema } from './actions';

/** Recompensa de un código VIP. La define la intranet; FiveM solo la entrega (el cliente nunca la envía). */
export const vipRewardSchema = z.object({
  label: z.string().trim().min(2).max(80).optional(),
  coins: z.number().int().min(1).max(1_000_000).optional(),
  money: z.number().int().min(1).max(100_000_000).optional(),
  bank: z.number().int().min(1).max(100_000_000).optional(),
  items: z.array(z.object({ name: z.string().regex(/^[a-zA-Z0-9_]{1,64}$/), count: z.number().int().min(1).max(10_000) })).max(20).optional(),
  vehicle: z.object({ model: vehicleModelSchema, type: z.enum(['car', 'boat', 'heli', 'plane']).default('car') }).optional(),
}).strict().refine((r) => !!(r.coins || r.money || r.bank || r.items?.length || r.vehicle), { message: 'La recompensa no puede estar vacía' });
export type VipReward = z.infer<typeof vipRewardSchema>;

export const VIP_CODE_STATUSES = ['active', 'disabled', 'revoked'] as const;
export const VIP_REDEMPTION_STATUSES = ['reserved', 'completed', 'failed', 'uncertain'] as const;
/** Formato de los códigos generados: MR-XXXX-XXXX-XXXX (sin 0/O/1/I para evitar confusiones). */
export const VIP_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const vipCodeInputSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{8,32}$/);

export const vipGenerateSchema = z.object({
  count: z.number().int().min(1).max(200),
  category: z.string().trim().regex(/^[\p{L}0-9 _-]{2,40}$/u, 'Categoría inválida'),
  reward: vipRewardSchema,
  maxUses: z.number().int().min(1).max(100_000).default(1),
  perPlayerLimit: z.number().int().min(1).max(100).default(1),
  startsAt: z.string().datetime().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  note: z.string().trim().max(255).nullable().optional(),
  reason: z.string().trim().min(5).max(500),
}).refine((v) => !v.startsAt || !v.expiresAt || new Date(v.expiresAt) > new Date(v.startsAt), { message: 'La expiración debe ser posterior al inicio', path: ['expiresAt'] })
  .refine((v) => v.perPlayerLimit <= v.maxUses, { message: 'El límite por jugador no puede superar los usos totales', path: ['perPlayerLimit'] });

export const REPORT_STATUSES = ['pending', 'in_progress', 'resolved', 'closed'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = { pending: 'Pendiente', in_progress: 'En atención', resolved: 'Resuelto', closed: 'Cerrado' };
