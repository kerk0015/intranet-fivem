import { z } from 'zod';

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(25),
  q: z.string().trim().max(100).optional(),
  sort: z.string().trim().max(40).optional(),
  dir: z.enum(['asc', 'desc']).default('desc'),
});
export type PaginationQuery = z.infer<typeof paginationQuery>;

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export const reasonSchema = z.string().trim().min(5, 'El motivo debe tener al menos 5 caracteres').max(1000);

export const passwordSchema = z
  .string()
  .min(12, 'Mínimo 12 caracteres')
  .max(128, 'Máximo 128 caracteres')
  .refine((p) => /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p), 'Debe incluir mayúsculas, minúsculas y números');

export const usernameSchema = z.string().trim().min(3).max(32).regex(/^[a-zA-Z0-9_.-]+$/, 'Solo letras, números, punto, guion y guion bajo');

export const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(256),
});

export const totpCodeSchema = z.string().trim().regex(/^\d{6}$/, 'Código de 6 dígitos');

export const NOTIFICATION_TYPES = [
  'info', 'admin', 'warning', 'error', 'security', 'direction', 'ticket', 'staff', 'faction', 'mafia', 'event',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const TICKET_STATUSES = ['open', 'pending', 'assigned', 'in_progress', 'escalated', 'resolved', 'closed'] as const;
export const TICKET_STATUS_LABELS: Record<(typeof TICKET_STATUSES)[number], string> = {
  open: 'Abierto', pending: 'Pendiente', assigned: 'Asignado', in_progress: 'En progreso',
  escalated: 'Escalado', resolved: 'Resuelto', closed: 'Cerrado',
};

export const JOB_CATEGORIES = ['government', 'emergency', 'business', 'civil', 'criminal', 'other'] as const;
export const JOB_CATEGORY_LABELS: Record<(typeof JOB_CATEGORIES)[number], string> = {
  government: 'Gubernamental', emergency: 'Servicio de emergencia', business: 'Empresa privada',
  civil: 'Trabajo civil', criminal: 'Organización ilegal', other: 'Otro',
};
