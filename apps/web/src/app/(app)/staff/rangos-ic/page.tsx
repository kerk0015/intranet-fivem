'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader, QueryState, Section, SourceBadge } from '@/components/common';
import { ConfirmReason } from '@/components/confirm';
import { DataTable } from '@/components/data-table';
import { OpStatus } from '@/components/op-status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect } from '@/components/ui/input';
import { fmtDate } from '@/lib/format';
import { useAction, useApi, useCan, useRealtimeInvalidate } from '@/lib/hooks';

interface Member { identifier: string; name: string | null; admin: number; tempAdmin: number; level: number; label: string; permissionsActive: boolean; online: boolean; lastDisconnect: string | null }
interface Hist { id: number; identifier: string; character_name: string | null; status: string; level: string | number | null; from_level: string | null; reason: string; error: string | null; created_at: string; requested_by: string | null }
interface Res { levels: Record<string, string>; authority: number; members: Member[]; history: Hist[] }

function RankChanger({ identifier, current, levels, authority, onDone }: { identifier: string; current: number; levels: Record<string, string>; authority: number; onDone?: () => void }) {
  const [level, setLevel] = useState(String(current));
  const set = useAction<{ level: number; reason: string }>({ path: `/characters/${identifier}/staff-rank`, invalidate: [['ic-ranks'], ['operations']], success: 'Cambio enviado a FiveM: el resultado aparecerá en el historial', ...(onDone ? { onSuccess: onDone } : {}) });
  const options = Object.entries(levels).filter(([k]) => Number(k) < authority);
  if (current >= authority) return <span className="text-xs text-muted-foreground">Rango igual o superior al tuyo</span>;
  return (
    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <NativeSelect aria-label="Nuevo nivel" className="h-8 w-40" value={level} onChange={(e) => setLevel(e.target.value)}>
        {options.map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}
      </NativeSelect>
      <ConfirmReason title={Number(level) === 0 ? 'Retirar rango IC' : 'Cambiar rango IC'} destructive={Number(level) === 0} loading={set.isPending}
        description="Se aplica en el juego mediante bm_lib (users.admin / temp_admin). Si está desconectado, se refleja al reconectar."
        trigger={<Button size="sm" variant="outline" disabled={Number(level) === current}>Aplicar</Button>}
        onConfirm={(reason) => set.mutateAsync({ level: Number(level), reason })} />
    </div>
  );
}

export default function IcRanksPage() {
  const can = useCan();
  const q = useApi<Res>(['ic-ranks'], '/characters/staff-ranks/list');
  useRealtimeInvalidate(['action:update'], [['ic-ranks']]);
  const [newId, setNewId] = useState('');
  return (
    <>
      <PageHeader title="Rangos IC del Staff" description="Rangos administrativos del juego (bm_lib). No es un sistema paralelo: la intranet solo solicita el cambio y FiveM lo aplica con la misma función que /setrank." actions={<SourceBadge live={false} />} />
      <QueryState query={q}>
        {(d) => {
          const columns: ColumnDef<Member, unknown>[] = [
            { id: 'name', header: 'Personaje', cell: ({ row }) => <Link className="hover:underline" href={`/jugadores/${row.original.identifier}`}>{row.original.name ?? `${row.original.identifier.slice(0, 10)}…`}</Link> },
            { id: 'level', header: 'Rango', cell: ({ row }) => <Badge variant="violet">{row.original.level} · {row.original.label}</Badge> },
            { id: 'perm', header: 'Permisos', cell: ({ row }) => row.original.permissionsActive ? <Badge variant="success">Con permisos</Badge> : <Badge variant="secondary" title="temp_admin > 0 y admin = 0: elige con/sin permisos al entrar">Pendiente de activar</Badge> },
            { id: 'online', header: 'Conexión', cell: ({ row }) => row.original.online ? <Badge variant="success">Conectado</Badge> : <span className="text-xs text-muted-foreground">{fmtDate(row.original.lastDisconnect)}</span> },
            ...(can('staff.ic_ranks') ? [{ id: 'change', header: 'Cambiar', cell: ({ row }: { row: { original: Member } }) => <RankChanger identifier={row.original.identifier} current={row.original.level} levels={d.levels} authority={d.authority} /> } as ColumnDef<Member, unknown>] : []),
          ];
          return (
            <div className="grid gap-4">
              {can('staff.ic_ranks') && (
                <Section title="Asignar rango a un personaje" description={`Tu grado permite asignar niveles menores a ${d.authority} (${d.levels[String(d.authority)] ?? d.authority}). Nadie puede asignar un rango igual o superior al propio.`}>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <Field label="Identificador del personaje (40 caracteres hex)"><Input value={newId} onChange={(e) => setNewId(e.target.value.trim().toLowerCase())} placeholder="users.identifier" className="font-mono sm:w-[26rem]" /></Field>
                    {/^[a-f0-9]{40}$/.test(newId) ? <RankChanger identifier={newId} current={0} levels={d.levels} authority={d.authority} onDone={() => setNewId('')} /> : <span className="pb-2 text-xs text-muted-foreground"><ShieldCheck className="mr-1 inline size-3" />Ingresa un identificador válido</span>}
                  </div>
                </Section>
              )}
              <DataTable columns={columns} rows={d.members} rowKey={(r) => r.identifier} emptyTitle="No hay personajes con rango IC" />
              <Section title="Historial de cambios desde la intranet">
                <DataTable rows={d.history} rowKey={(r) => String(r.id)} emptyTitle="Sin cambios registrados" columns={[
                  { id: 'when', header: 'Fecha', cell: ({ row }) => fmtDate(row.original.created_at) },
                  { id: 'who', header: 'Personaje', cell: ({ row }) => row.original.character_name ?? `${row.original.identifier.slice(0, 10)}…` },
                  { id: 'change', header: 'Cambio', cell: ({ row }) => `${row.original.from_level ?? '?'} → ${row.original.level ?? '?'}` },
                  { id: 'status', header: 'Resultado', cell: ({ row }) => <div><OpStatus status={row.original.status} />{row.original.error && <p className="text-xs text-muted-foreground">{row.original.error}</p>}</div> },
                  { id: 'by', header: 'Solicitado por', cell: ({ row }) => row.original.requested_by ?? '—' },
                  { id: 'reason', header: 'Motivo', cell: ({ row }) => <span className="text-xs">{row.original.reason}</span> },
                ]} />
              </Section>
            </div>
          );
        }}
      </QueryState>
    </>
  );
}
