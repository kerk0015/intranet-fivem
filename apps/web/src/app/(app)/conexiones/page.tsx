'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Mono, PageHeader, QueryState, Section } from '@/components/common';
import { DataTable, useServerTable } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { NativeSelect } from '@/components/ui/input';
import { qs } from '@/lib/api';
import { fmtDate, fmtDuration } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Row { id: number; identifier: string; server_id: number | null; player_name: string | null; connected_at: string; disconnected_at: string | null; disconnect_reason: string | null; ip_masked?: string | null; country?: string | null; duration_seconds: number }

export default function ConnectionsPage() {
  const router = useRouter();
  const table = useServerTable();
  const [open, setOpen] = useState('');
  const q = useApi<{ items: Row[]; total: number; recentDisconnectsDb: { identifier: string; firstname: string | null; lastname: string | null; last_disconnect: string }[]; note: string }>(['connections', table.state, open], `/connections${qs({ page: table.state.page, pageSize: table.state.pageSize, q: table.state.q, open })}`);
  const columns: ColumnDef<Row, unknown>[] = [
    { id: 'player', header: 'Jugador', cell: ({ row }) => <div><p className="font-medium">{row.original.player_name ?? '—'}</p><Mono>{row.original.identifier.slice(0, 16)}…</Mono></div> },
    { id: 'sid', header: 'ID sesión', cell: ({ row }) => row.original.server_id ?? '—' },
    { id: 'in', header: 'Conexión', cell: ({ row }) => fmtDate(row.original.connected_at) },
    { id: 'out', header: 'Desconexión', cell: ({ row }) => row.original.disconnected_at ? fmtDate(row.original.disconnected_at) : <Badge variant="success">En línea</Badge> },
    { id: 'dur', header: 'Duración', cell: ({ row }) => fmtDuration(Number(row.original.duration_seconds)) },
    ...(q.data?.items[0] && 'ip_masked' in q.data.items[0] ? [{ id: 'ip', header: 'IP / país aprox.', cell: ({ row }: { row: { original: Row } }) => <span className="flex gap-1"><Mono>{row.original.ip_masked ?? '—'}</Mono>{row.original.country && <Badge variant="outline">{row.original.country}</Badge>}</span> } as ColumnDef<Row, unknown>] : []),
    { id: 'reason', header: 'Motivo', cell: ({ row }) => <span className="line-clamp-1 max-w-48 text-xs text-muted-foreground">{row.original.disconnect_reason ?? ''}</span> },
  ];
  return (
    <>
      <PageHeader title="Conexiones y sesiones" description="Conexiones a FiveM registradas por el bridge (distintas de las sesiones de la intranet, que están en Seguridad). Las IP se enmascaran y solo el personal de seguridad ve el país aproximado." />
      <DataTable columns={columns} rows={q.data?.items} total={q.data?.total} loading={q.isLoading} error={q.error} table={table} searchPlaceholder="Nombre o identifier…" rowKey={(r) => String(r.id)} onRowClick={(r) => router.push(`/jugadores/${r.identifier}`)} emptyTitle="Sin conexiones registradas" emptyDescription="Se registran desde que intranet_bridge está activo."
        toolbar={<NativeSelect aria-label="Estado" className="w-40" value={open} onChange={(e) => setOpen(e.target.value)}><option value="">Todas</option><option value="true">En curso</option><option value="false">Finalizadas</option></NativeSelect>} />
      <QueryState query={q} skeleton={null}>
        {(d) => (
          <Section title="Últimas desconexiones según users.last_disconnect" description="Dato persistido por el servidor (independiente del bridge)." className="mt-4">
            <ul className="grid gap-1 text-sm sm:grid-cols-2">{d.recentDisconnectsDb.map((u) => <li key={u.identifier} className="flex justify-between"><a className="hover:underline" href={`/jugadores/${u.identifier}`}>{[u.firstname, u.lastname].filter(Boolean).join(' ') || u.identifier}</a><span className="text-xs text-muted-foreground">{fmtDate(u.last_disconnect)}</span></li>)}</ul>
          </Section>
        )}
      </QueryState>
    </>
  );
}
