'use client';
import { Heart, Shield, Zap } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { fmtNumber } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { EmptyState } from './common';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Dialog, DialogContent } from './ui/dialog';
import { Field, Input, NativeSelect, Textarea } from './ui/input';
import { ProgressBar } from './ui/misc';

export function StatBar({ label, value, max = 100, icon, color, suffix }: { label: string; value: number | null | undefined; max?: number; icon?: React.ReactNode; color: string; suffix?: string }) {
  const v = value === null || value === undefined ? null : Number(value);
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5 text-muted-foreground [&_svg]:size-3.5">{icon}{label}</span>
        <span className="font-medium tabular-nums">{v === null ? 'No disponible' : `${Math.round(v)}${suffix ?? ` / ${max}`}`}</span>
      </div>
      <ProgressBar value={v} max={max} label={label} indicatorClassName={color} />
    </div>
  );
}

export interface InvItem { slot: number | null; name: string; count: number; metadata: Record<string, unknown>; isWeapon: boolean; def: { label: string; weight: number | null; description: string | null; rarity: string | null; image: string | null } | null }

/** Cuadrícula visual de inventario (objetos virtuales del juego). */
export function InventoryGrid({ items, imageBaseUrl }: { items: InvItem[]; imageBaseUrl: string | null }) {
  if (!items.length) return <EmptyState title="Inventario vacío" description="No hay objetos registrados en este inventario." />;
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
      {items.map((i, idx) => {
        const img = i.def?.image ?? (imageBaseUrl ? `${imageBaseUrl.replace(/\/$/, '')}/${i.name}.png` : null);
        const meta = Object.entries(i.metadata).filter(([k]) => ['serial', 'durability', 'ammo', 'registered', 'label', 'description'].includes(k));
        return (
          <li key={`${i.slot}-${i.name}-${idx}`} className={cn('group relative flex flex-col items-center gap-1 rounded-lg border border-border bg-muted/30 p-2 text-center', i.isWeapon && 'border-warning/40', i.def?.rarity && 'ring-1 ring-secondary/40')}
            title={[i.def?.label ?? i.name, i.def?.description, ...meta.map(([k, v]) => `${k}: ${String(v)}`)].filter(Boolean).join('\n')}>
            {i.slot !== null && <span className="absolute left-1.5 top-1 text-[10px] text-muted-foreground">{i.slot}</span>}
            <span className="absolute right-1.5 top-1 text-[11px] font-semibold tabular-nums">x{fmtNumber(i.count)}</span>
            <div className="mt-3 flex size-12 items-center justify-center">
              {img ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={img} alt="" className="max-h-12 max-w-12 object-contain" loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
              ) : <span className="text-xl text-muted-foreground">▣</span>}
            </div>
            <span className="line-clamp-2 text-[11px] font-medium leading-tight">{i.def?.label ?? i.name}</span>
            {i.def?.weight !== null && i.def?.weight !== undefined && <span className="text-[10px] text-muted-foreground">{fmtNumber(i.def.weight * i.count)} g</span>}
            {typeof i.metadata['durability'] === 'number' && <ProgressBar value={Number(i.metadata['durability'])} label="Durabilidad" className="h-1" indicatorClassName="bg-warning" />}
          </li>
        );
      })}
    </ul>
  );
}

export const HEALTH_ICONS = { health: <Heart />, armor: <Shield />, stress: <Zap /> };

interface ActionCatalog { type: string; label: string; allowed: boolean; adminPermission: string | null; minGrade: number }

/**
 * Acciones autorizadas sobre un jugador conectado (ejecutadas por intranet_bridge mediante funciones del recurso).
 * El backend valida permisos y `admin_permissions`; aquí solo se muestran las permitidas.
 */
export function PlayerActions({ identifier, serverId }: { identifier: string; serverId: number | null }) {
  const catalog = useApi<ActionCatalog[]>(['actions', 'catalog'], '/actions/catalog');
  const [type, setType] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [job, setJob] = useState('');
  const [grade, setGrade] = useState('0');
  const [hours, setHours] = useState('24');
  const [loading, setLoading] = useState(false);
  const allowed = (catalog.data ?? []).filter((a) => a.allowed && a.type !== 'unban' && (serverId !== null || a.type === 'ban'));
  const submit = async () => {
    if (!type) return;
    setLoading(true);
    try {
      let r: { id: string };
      if (type === 'ban' || type === 'warn' || type === 'kick') {
        r = await api('/sanctions/apply', { method: 'POST', body: type === 'ban' ? { kind: 'ban', identifier, ...(serverId ? { serverId } : {}), durationHours: Number(hours), reason } : { kind: type, identifier, serverId, reason } });
      } else {
        const payload: Record<string, unknown> = { serverId };
        if (type === 'message') payload['message'] = message;
        if (type === 'setjob') Object.assign(payload, { job, grade: Number(grade), slot: 'job' });
        r = await api('/actions', { method: 'POST', body: { type, payload, targetIdentifier: identifier, reason } });
      }
      toast.success('Acción enviada a FiveM', { description: `Estado: pendiente (${r.id.slice(0, 8)}). Recibirás el resultado en tiempo real.` });
      setType(null); setReason(''); setMessage('');
    } catch (e) { toast.error(e instanceof ApiError ? e.message : 'No se pudo solicitar la acción.'); }
    finally { setLoading(false); }
  };
  if (!allowed.length) return null;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {allowed.map((a) => (
          <Button key={a.type} size="sm" variant={a.type === 'ban' || a.type === 'kick' ? 'destructive' : 'outline'} onClick={() => setType(a.type)}>{a.label}</Button>
        ))}
      </div>
      <Dialog open={type !== null} onOpenChange={(o) => { if (!o) setType(null); }}>
        <DialogContent title={allowed.find((a) => a.type === type)?.label ?? 'Acción'} description="Se ejecutará en FiveM mediante el recurso autorizado. Estados: pendiente → ejecutando → completada / fallida / expirada.">
          {type === 'message' && <Field label="Mensaje"><Input value={message} onChange={(e) => setMessage(e.target.value)} maxLength={300} /></Field>}
          {type === 'setjob' && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Trabajo (nombre interno)"><Input value={job} onChange={(e) => setJob(e.target.value.toLowerCase())} placeholder="police" /></Field>
              <Field label="Grado"><Input type="number" min={0} value={grade} onChange={(e) => setGrade(e.target.value)} /></Field>
            </div>
          )}
          {type === 'ban' && (
            <Field label="Duración">
              <NativeSelect value={hours} onChange={(e) => setHours(e.target.value)}>
                <option value="24">24 horas</option><option value="72">3 días</option><option value="168">7 días</option><option value="720">30 días</option><option value="0">Permanente</option>
              </NativeSelect>
            </Field>
          )}
          <Field label="Motivo (obligatorio, queda en auditoría)"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setType(null)}>Cancelar</Button>
            <Button variant={type === 'ban' || type === 'kick' ? 'destructive' : 'default'} loading={loading} disabled={reason.trim().length < 5 || (type === 'message' && !message.trim()) || (type === 'setjob' && !job)} onClick={() => void submit()}>Confirmar</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function OnlineDot({ online }: { online: boolean | null }) {
  if (online === null) return <Badge variant="secondary">Desconocido</Badge>;
  return online ? <Badge variant="success"><span className="size-1.5 rounded-full bg-success" /> Conectado</Badge> : <Badge variant="secondary">Desconectado</Badge>;
}
