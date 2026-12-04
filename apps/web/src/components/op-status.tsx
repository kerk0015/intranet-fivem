'use client';
import { Badge } from './ui/badge';

/** Estado REAL de una operación ejecutada en FiveM (nunca se muestra éxito antes de la confirmación). */
const OP: Record<string, { label: string; variant: 'secondary' | 'success' | 'warning' | 'destructive' | 'outline' | 'default' }> = {
  pending: { label: 'Pendiente en FiveM', variant: 'warning' },
  reserved: { label: 'Entregando', variant: 'warning' },
  completed: { label: 'Completada', variant: 'success' },
  failed: { label: 'Fallida', variant: 'destructive' },
  expired: { label: 'Sin confirmar', variant: 'destructive' },
  uncertain: { label: 'Interrumpida · revisar', variant: 'warning' },
  active: { label: 'Activa', variant: 'success' },
  released: { label: 'Liberado', variant: 'secondary' },
};

export function OpStatus({ status }: { status: string }) {
  const s = OP[status] ?? { label: status, variant: 'outline' as const };
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

export const OP_KIND_LABEL: Record<string, string> = {
  coins: 'Coins', clear_inventory: 'Limpieza de inventario', vehicle: 'Entrega de vehículo', jail: 'Prisión', unjail: 'Liberación', staff_rank: 'Rango IC',
  mafia_create: 'Crear mafia', mafia_update: 'Modificar mafia', mafia_member_set: 'Integrante (alta/rango)', mafia_member_remove: 'Retirar integrante',
  mafia_vehicle_add: 'Agregar vehículo', mafia_vehicle_remove: 'Retirar vehículo', mafia_stash_item: 'Depósito',
};

export const REPORT_VARIANT: Record<string, 'warning' | 'default' | 'success' | 'secondary'> = { pending: 'warning', in_progress: 'default', resolved: 'success', closed: 'secondary' };
