'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { PageHeader, SourceBadge } from '@/components/common';
import { DataTable } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { ProgressBar } from '@/components/ui/misc';
import { fmtRelative } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { getSocket } from '@/lib/socket';

interface OnlinePlayer { identifier: string; name: string; fivemName?: string; job: string | null; jobGrade?: number | null; serverId: number | null; health: number | null; maxHealth?: number | null; armor: number | null; ping: number | null; isDead?: boolean | null; staffOnDuty: boolean; connectedAt?: string | null }

export default function OnlinePlayersPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [filter, setFilter] = useState('');
  const q = useApi<{ source: 'bridge' | 'database'; bridgeConnected: boolean; players: OnlinePlayer[] }>(['players', 'online'], '/players/online', { refetchInterval: 10_000 });
  useEffect(() => {
    const s = getSocket();
    const h = () => void qc.invalidateQueries({ queryKey: ['players', 'online'] });
    s.on('players:update', h);
    return () => { s.off('players:update', h); };
  }, [qc]);
  const rows = useMemo(() => (q.data?.players ?? []).filter((p) => !filter || `${p.name} ${p.fivemName ?? ''} ${p.serverId ?? ''} ${p.job ?? ''}`.toLowerCase().includes(filter.toLowerCase())), [q.data, filter]);
  const live = q.data?.source === 'bridge';
  const columns: ColumnDef<OnlinePlayer, unknown>[] = [
    { id: 'id', header: 'ID', cell: ({ row }) => row.original.serverId ?? '—' },
    { id: 'name', header: 'Personaje', cell: ({ row }) => <div><p className="font-medium">{row.original.name}</p>{row.original.fivemName && <p className="text-xs text-muted-foreground">{row.original.fivemName}</p>}</div> },
    { id: 'job', header: 'Trabajo', cell: ({ row }) => `${row.original.job ?? '—'}${row.original.jobGrade !== undefined && row.original.jobGrade !== null ? ` · ${row.original.jobGrade}` : ''}` },
    { id: 'health', header: 'Vida', cell: ({ row }) => row.original.health === null ? '—' : <div className="w-24"><ProgressBar value={row.original.health} max={row.original.maxHealth ?? 200} label="Vida" indicatorClassName="bg-destructive" /></div> },
    { id: 'armor', header: 'Chaleco', cell: ({ row }) => row.original.armor === null ? '—' : <div className="w-24"><ProgressBar value={row.original.armor} label="Chaleco" /></div> },
    { id: 'ping', header: 'Ping', cell: ({ row }) => row.original.ping !== null ? `${row.original.ping} ms` : '—' },
    { id: 'flags', header: 'Estado', cell: ({ row }) => <div className="flex gap-1">{row.original.isDead && <Badge variant="destructive">Muerto</Badge>}{row.original.staffOnDuty && <Badge variant="violet">Staff en servicio</Badge>}</div> },
    { id: 'since', header: 'Conectado', cell: ({ row }) => <span className="text-xs text-muted-foreground">{fmtRelative(row.original.connectedAt ?? null)}</span> },
  ];
  return (
    <>
      <PageHeader title="Jugadores conectados" description={live ? 'Datos en tiempo real del bridge (se actualiza automáticamente).' : 'FiveM no está conectado: se muestra users.online (persistido, puede estar desactualizado).'} actions={q.data && <SourceBadge live={live} />} />
      <DataTable columns={columns} rows={rows} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={(r) => r.identifier}
        onRowClick={(r) => router.push(`/jugadores/${r.identifier}`)} emptyTitle="No hay jugadores conectados"
        toolbar={<Input aria-label="Filtrar" placeholder="Filtrar por nombre, ID o trabajo…" className="w-72" value={filter} onChange={(e) => setFilter(e.target.value)} />} />
    </>
  );
}
