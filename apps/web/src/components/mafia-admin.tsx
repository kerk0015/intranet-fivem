'use client';
import { MAFIA_LEVELS } from '@intranet/shared';
import { Car, Crown, PackagePlus, Save, UserMinus, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Section } from './common';
import { ConfirmReason } from './confirm';
import { DataTable } from './data-table';
import { OP_KIND_LABEL, OpStatus } from './op-status';
import { Button } from './ui/button';
import { Field, Input, NativeSelect } from './ui/input';
import { fmtDate } from '@/lib/format';
import { useAction, useApi, useCan, useRealtimeInvalidate } from '@/lib/hooks';

/** Puntos de mrv_mafias (metadata). garage/heli llevan orientación (heading). */
export const MAFIA_POINTS: { key: string; label: string; heading: boolean; required?: boolean }[] = [
  { key: 'garage', label: 'Garaje', heading: true, required: true }, { key: 'inventory', label: 'Inventario (stash)', heading: false, required: true },
  { key: 'heli', label: 'Helipuerto', heading: true }, { key: 'wardobe', label: 'Vestuario', heading: false }, { key: 'revivir', label: 'Revivir', heading: false },
  { key: 'accesories', label: 'Accesorios', heading: false }, { key: 'shop', label: 'Tienda', heading: false },
];

/** Convierte «x, y, z[, heading]» (como lo copia /coords en el juego) en un punto validado. */
export function parsePoint(text: string, heading: boolean): { x: number; y: number; z: number; w?: number } | null | 'invalid' {
  if (!text.trim()) return null;
  const n = text.replace(/vector[34]\(|\)/gi, '').split(/[\s,]+/).filter(Boolean).map(Number);
  if (n.length < 3 || n.some((v) => !Number.isFinite(v))) return 'invalid';
  const [x, y, z, w] = n as [number, number, number, number | undefined];
  if (Math.abs(x) > 10000 || Math.abs(y) > 10000 || z < -500 || z > 3000) return 'invalid';
  return heading ? { x, y, z, w: w ?? 0 } : { x, y, z };
}

export function PointsEditor({ value, onChange }: { value: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {MAFIA_POINTS.map((p) => {
        const parsed = parsePoint(value[p.key] ?? '', p.heading);
        return (
          <Field key={p.key} label={`${p.label}${p.required ? ' *' : ''}`} hint={p.heading ? 'x, y, z, heading' : 'x, y, z'} {...(parsed === 'invalid' ? { error: 'Coordenadas inválidas' } : {})}>
            <Input value={value[p.key] ?? ''} onChange={(e) => onChange({ ...value, [p.key]: e.target.value })} placeholder={p.heading ? '-1234.5, 456.7, 30.1, 90.0' : '-1234.5, 456.7, 30.1'} className="font-mono text-xs" />
          </Field>
        );
      })}
    </div>
  );
}

export function pointsPayload(v: Record<string, string>): { points: Record<string, unknown>; errors: string[] } {
  const points: Record<string, unknown> = {}; const errors: string[] = [];
  for (const p of MAFIA_POINTS) {
    const r = parsePoint(v[p.key] ?? '', p.heading);
    if (r === 'invalid') errors.push(`${p.label}: coordenadas inválidas`);
    else if (r) points[p.key] = r;
  }
  return { points, errors };
}

interface Member { key: string; identifier: string | null; name: string | null; characterName: string | null; rank: unknown; role: string }
interface Hist { id: number; operation: string; status: string; target_identifier: string | null; reason: string; error: string | null; created_at: string; requested_by: string | null }

/** Gestión de una mafia de mrv_mafias: todas las escrituras las ejecuta el recurso en FiveM (exports de intranet_api.lua). */
export function MafiaAdmin({ id, members, vehicleList, level }: { id: string; members: Member[]; vehicleList: string[]; level: number | null }) {
  const can = useCan();
  const base = `/mafias/mrv_mafias/${id}`;
  const hist = useApi<{ items: Hist[] }>(['mafias', 'ops', id], `${base}/operations`);
  useRealtimeInvalidate(['action:update'], [['mafias']]);
  const inv = [['mafias']];
  const ok = 'Solicitud enviada al recurso de mafias. El resultado aparecerá en el historial.';
  const member = useAction<{ identifier: string; rank: 0 | 1; reason: string }>({ path: `${base}/members`, invalidate: inv, success: ok });
  const remove = useAction<{ identifier: string; reason: string }>({ path: `${base}/members/remove`, invalidate: inv, success: ok });
  const veh = useAction<{ model: string; op: 'add' | 'remove'; reason: string }>({ path: `${base}/vehicles`, invalidate: inv, success: ok });
  const stash = useAction<{ stash: string; item: string; count: number; reason: string }>({ path: `${base}/stash`, invalidate: inv, success: ok });
  const update = useAction<Record<string, unknown>>({ path: `${base}/update`, invalidate: inv, success: ok });
  const [newMember, setNewMember] = useState('');
  const [newRank, setNewRank] = useState<'0' | '1'>('0');
  const [model, setModel] = useState('');
  const [item, setItem] = useState({ stash: 'main', item: '', count: '' });
  const [upd, setUpd] = useState({ level: String(level ?? ''), days: '' });
  const [pts, setPts] = useState<Record<string, string>>({});
  const ptsPayload = pointsPayload(pts);

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      {can('mafias.members') && (
        <Section title="Integrantes" description="Jefe = rank 1. Un personaje solo puede pertenecer a una mafia.">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <Field label="Identificador del personaje"><Input value={newMember} onChange={(e) => setNewMember(e.target.value.trim().toLowerCase())} className="font-mono text-xs sm:w-80" placeholder="users.identifier (40 hex)" /></Field>
            <Field label="Rango"><NativeSelect value={newRank} onChange={(e) => setNewRank(e.target.value as '0' | '1')}><option value="0">Integrante (0)</option><option value="1">Jefe (1)</option></NativeSelect></Field>
            <ConfirmReason title="Agregar integrante" description="Se agrega en el recurso de mafias (memoria + base de datos)." loading={member.isPending}
              trigger={<Button disabled={!/^[a-f0-9]{40}$/.test(newMember)}><UserPlus /> Agregar</Button>}
              onConfirm={(reason) => member.mutateAsync({ identifier: newMember, rank: Number(newRank) as 0 | 1, reason }).then(() => setNewMember(''))} />
          </div>
          <ul className="mt-3 divide-y divide-border text-sm">
            {members.filter((m) => m.identifier).map((m) => (
              <li key={m.key} className="flex flex-wrap items-center gap-2 py-2">
                <span className="min-w-0 flex-1 truncate">{m.characterName ?? m.name}</span>
                <ConfirmReason title={m.rank === 1 ? 'Quitar jefatura' : 'Nombrar jefe'} description="Cambia el rank del integrante en mrv_mafias." loading={member.isPending}
                  trigger={<Button size="sm" variant="ghost"><Crown /> {m.rank === 1 ? 'Quitar jefe' : 'Hacer jefe'}</Button>}
                  onConfirm={(reason) => member.mutateAsync({ identifier: m.identifier!, rank: m.rank === 1 ? 0 : 1, reason })} />
                <ConfirmReason title="Retirar integrante" description={`${m.characterName ?? m.name} dejará de pertenecer a la mafia.`} destructive loading={remove.isPending}
                  trigger={<Button size="sm" variant="ghost"><UserMinus /> Retirar</Button>}
                  onConfirm={(reason) => remove.mutateAsync({ identifier: m.identifier!, reason })} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      {can('mafias.assets') && (
        <Section title="Vehículos y depósitos">
          <div className="flex items-end gap-2">
            <Field label="Modelo"><Input value={model} onChange={(e) => setModel(e.target.value.toLowerCase())} placeholder="sultan" /></Field>
            <ConfirmReason title={`Agregar ${model}`} description="Se agrega a la lista del garaje de la mafia." loading={veh.isPending}
              trigger={<Button variant="outline" disabled={!/^[a-z0-9_]{2,32}$/.test(model) || vehicleList.includes(model)}><Car /> Agregar</Button>}
              onConfirm={(reason) => veh.mutateAsync({ model, op: 'add', reason }).then(() => setModel(''))} />
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {vehicleList.map((v) => (
              <ConfirmReason key={v} title={`Retirar ${v}`} description="Se quita de la lista del garaje de la mafia." destructive loading={veh.isPending}
                trigger={<Button size="sm" variant="outline" className="font-mono text-xs">{v} ×</Button>} onConfirm={(reason) => veh.mutateAsync({ model: v, op: 'remove', reason })} />
            ))}
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-[auto_1fr_auto_auto] sm:items-end">
            <Field label="Depósito"><NativeSelect value={item.stash} onChange={(e) => setItem({ ...item, stash: e.target.value })}><option value="main">General</option><option value="boss">Jefatura</option></NativeSelect></Field>
            <Field label="Objeto (nombre ox_inventory)"><Input value={item.item} onChange={(e) => setItem({ ...item, item: e.target.value })} placeholder="weapon_pistol" /></Field>
            <Field label="Cantidad (negativa = retirar)"><Input type="number" value={item.count} onChange={(e) => setItem({ ...item, count: e.target.value })} className="w-28" /></Field>
            <ConfirmReason title="Modificar depósito" description={`${Number(item.count) > 0 ? 'Agregar' : 'Retirar'} ${Math.abs(Number(item.count))}× ${item.item}.`} loading={stash.isPending}
              trigger={<Button variant="outline" disabled={!/^[A-Za-z0-9_]{1,64}$/.test(item.item) || !Number.isInteger(Number(item.count)) || Number(item.count) === 0}><PackagePlus /> Aplicar</Button>}
              onConfirm={(reason) => stash.mutateAsync({ stash: item.stash, item: item.item, count: Number(item.count), reason })} />
          </div>
        </Section>
      )}
      {can('mafias.create') && (
        <Section title="Nivel, vencimiento y puntos" className="lg:col-span-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Nivel"><NativeSelect value={upd.level} onChange={(e) => setUpd({ ...upd, level: e.target.value })}>{Object.entries(MAFIA_LEVELS).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</NativeSelect></Field>
            <Field label="Nuevo vencimiento (días desde hoy, opcional)"><Input type="number" min={1} max={3650} value={upd.days} onChange={(e) => setUpd({ ...upd, days: e.target.value })} /></Field>
          </div>
          <p className="my-2 text-xs text-muted-foreground">Puntos: completa solo los que quieras cambiar.</p>
          <PointsEditor value={pts} onChange={setPts} />
          {ptsPayload.errors.length > 0 && <p className="mt-2 text-xs text-destructive">{ptsPayload.errors.join(' · ')}</p>}
          <ConfirmReason title="Aplicar cambios" description="Se aplican en el recurso de mafias y se sincronizan a los integrantes conectados." loading={update.isPending}
            trigger={<Button className="mt-3" disabled={ptsPayload.errors.length > 0}><Save /> Aplicar</Button>}
            onConfirm={(reason) => update.mutateAsync({
              ...(upd.level && Number(upd.level) !== level ? { level: Number(upd.level) } : {}), ...(upd.days ? { expirationDays: Number(upd.days) } : {}),
              ...(Object.keys(ptsPayload.points).length ? { points: ptsPayload.points } : {}), reason,
            }).then(() => { setPts({}); setUpd((u) => ({ ...u, days: '' })); })} />
        </Section>
      )}
      <Section title="Historial de operaciones en FiveM" className="lg:col-span-2">
        <DataTable rows={hist.data?.items} loading={hist.isLoading} error={hist.error} rowKey={(r) => String(r.id)} emptyTitle="Sin operaciones" columns={[
          { id: 'when', header: 'Fecha', cell: ({ row }) => fmtDate(row.original.created_at) },
          { id: 'op', header: 'Operación', cell: ({ row }) => OP_KIND_LABEL[row.original.operation] ?? row.original.operation },
          { id: 'status', header: 'Resultado', cell: ({ row }) => <div><OpStatus status={row.original.status} />{row.original.error && <p className="max-w-xs text-xs text-muted-foreground">{row.original.error}</p>}</div> },
          { id: 'by', header: 'Staff', cell: ({ row }) => row.original.requested_by ?? '—' },
          { id: 'reason', header: 'Motivo', cell: ({ row }) => <span className="text-xs">{row.original.reason}</span> },
        ]} />
      </Section>
    </div>
  );
}
