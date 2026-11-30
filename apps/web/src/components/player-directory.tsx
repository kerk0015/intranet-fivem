'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { Copy, Eye } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageHeader, SourceBadge } from '@/components/common';
import { DataTable, useServerTable } from '@/components/data-table';
import { OnlineDot } from '@/components/player-bits';
import { Badge } from '@/components/ui/badge';
import { NativeSelect } from '@/components/ui/input';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/menus';
import { qs } from '@/lib/api';
import { fmtDate, fmtNumber } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export interface PlayerRow {
  identifier: string; name: string | null; job: string; jobLabel: string; jobGrade: number | null; job2: string; job2Label: string; job2Grade: number | null;
  isDead: boolean; online: boolean; onlineSource: string; serverId: number | null; lastDisconnect: string | null; playtimeRaw: number | null;
  mafias: { name: string; role: string }[]; steam64: string | null; discordId: string | null;
}

export function PlayerDirectory({ title, description, characterView }: { title: string; description: string; characterView?: boolean }) {
  const router = useRouter();
  const table = useServerTable({ sort: 'name', dir: 'asc' });
  const [job, setJob] = useState('');
  const [online, setOnline] = useState('');
  const [dead, setDead] = useState('');
  const jobs = useApi<{ items: { name: string; label: string }[] }>(['factions', 'all'], '/factions');
  const { state } = table;
  const q = useApi<{ items: PlayerRow[]; total: number; liveAvailable: boolean }>(['players', state, job, online, dead],
    `/players${qs({ page: state.page, pageSize: state.pageSize, q: state.q, sort: state.sort, dir: state.dir, job, online, dead })}`);

  const columns: ColumnDef<PlayerRow, unknown>[] = [
    { id: 'name', header: 'Personaje', enableSorting: true, cell: ({ row }) => (
      <div className="min-w-0">
        <p className="truncate font-medium">{row.original.name ?? 'Sin nombre'}</p>
        <p className="truncate font-mono text-[11px] text-muted-foreground">{row.original.identifier.slice(0, 16)}…</p>
      </div>
    ) },
    { id: 'job', header: 'Trabajo', enableSorting: true, cell: ({ row }) => <span>{row.original.jobLabel} <span className="text-muted-foreground">· {row.original.jobGrade ?? '—'}</span></span> },
    { id: 'job2', header: 'Trabajo secundario', cell: ({ row }) => row.original.job2 && row.original.job2 !== 'unemployed' ? <span>{row.original.job2Label} · {row.original.job2Grade}</span> : <span className="text-muted-foreground">—</span> },
    { id: 'mafia', header: 'Mafia', cell: ({ row }) => row.original.mafias.length ? row.original.mafias.map((m) => <Badge key={m.name} variant={m.role === 'boss' ? 'destructive' : 'secondary'}>{m.name}{m.role === 'boss' ? ' · Jefe' : ''}</Badge>) : <span className="text-muted-foreground">—</span> },
    ...(characterView ? [{ id: 'dead', header: 'Estado', cell: ({ row }: { row: { original: PlayerRow } }) => row.original.isDead ? <Badge variant="destructive">Muerto</Badge> : <Badge variant="success">Vivo</Badge> } as ColumnDef<PlayerRow, unknown>] : []),
    { id: 'online', header: 'Conexión', cell: ({ row }) => <div className="flex items-center gap-1.5"><OnlineDot online={row.original.online} />{row.original.serverId !== null && <Badge variant="outline">ID {row.original.serverId}</Badge>}</div> },
    { id: 'time', header: 'Tiempo acumulado', enableSorting: true, cell: ({ row }) => <span title="Valor de users.tiempo_acumulado (unidad definida por el recurso que lo escribe)">{fmtNumber(row.original.playtimeRaw)}</span> },
    { id: 'disconnect', header: 'Última desconexión', enableSorting: true, cell: ({ row }) => <span className="text-muted-foreground">{fmtDate(row.original.lastDisconnect)}</span> },
  ];

  return (
    <>
      <PageHeader title={title} description={description} actions={q.data && <SourceBadge live={q.data.liveAvailable} />} />
      <DataTable
        columns={columns} rows={q.data?.items} total={q.data?.total} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} table={table}
        searchPlaceholder="Nombre, apellido, Steam ID, Discord ID, identifier, trabajo o ID de sesión…"
        rowKey={(r) => r.identifier} onRowClick={(r) => router.push(`/jugadores/${r.identifier}`)}
        rowContextMenu={(r, tr) => (
          <ContextMenu key={r.identifier}>
            <ContextMenuTrigger asChild>{tr}</ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem onSelect={() => router.push(`/jugadores/${r.identifier}`)}><Eye /> Ver ficha</ContextMenuItem>
              <ContextMenuItem onSelect={() => { void navigator.clipboard.writeText(r.identifier); toast.success('Identifier copiado'); }}><Copy /> Copiar identifier</ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        )}
        toolbar={
          <>
            <NativeSelect aria-label="Filtrar por trabajo" className="w-44" value={job} onChange={(e) => { setJob(e.target.value); table.setState((s) => ({ ...s, page: 1 })); }}>
              <option value="">Todos los trabajos</option>
              {jobs.data?.items.map((j) => <option key={j.name} value={j.name}>{j.label}</option>)}
            </NativeSelect>
            <NativeSelect aria-label="Filtrar por conexión" className="w-40" value={online} onChange={(e) => { setOnline(e.target.value); table.setState((s) => ({ ...s, page: 1 })); }}>
              <option value="">Conexión: todos</option><option value="true">Conectados</option><option value="false">Desconectados</option>
            </NativeSelect>
            {characterView && (
              <NativeSelect aria-label="Filtrar por estado" className="w-36" value={dead} onChange={(e) => setDead(e.target.value)}>
                <option value="">Estado: todos</option><option value="false">Vivos</option><option value="true">Muertos</option>
              </NativeSelect>
            )}
          </>
        }
      />
    </>
  );
}
