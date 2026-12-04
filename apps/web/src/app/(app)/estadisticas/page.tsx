'use client';
import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader, StatCard } from '@/components/common';
import { DataTable, useServerTable } from '@/components/data-table';
import { RangeFilter, rangeQs, type Range } from '@/components/range-filter';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/misc';
import { qs } from '@/lib/api';
import { fmtDate, fmtDuration, fmtNumber } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Row { identifier: string; seconds: number; sessions: number; unclosed: number; unexpected: number; lastSeen: string | null; online: boolean; playerName: string | null; characterName: string | null; staffLevel: number | null }
interface Res { items: Row[]; total: number; totals: { seconds: number; players: number; sessions: number; unclosed: number; unexpected: number }; coverageFrom: string | null; truncated: boolean; liveAvailable: boolean }

export default function PlaytimePage() {
  const [scope, setScope] = useState<'players' | 'staff'>('players');
  const [range, setRange] = useState<Range>({ range: 'week' });
  const table = useServerTable({ pageSize: 25 });
  const { state } = table;
  const extra = qs({ scope, q: state.q, page: state.page, pageSize: state.pageSize }).replace('?', '&');
  const q = useApi<Res>(['stats', 'playtime', scope, range, state], `/stats/playtime${rangeQs(range)}${extra}`);
  const t = q.data?.totals;
  const columns: ColumnDef<Row, unknown>[] = [
    { id: 'name', header: scope === 'staff' ? 'Miembro del Staff' : 'Jugador', cell: ({ row }) => (
      <Link className="block min-w-36 hover:underline" href={`/jugadores/${row.original.identifier}`}>
        <span className="font-medium">{row.original.characterName ?? row.original.playerName ?? 'Sin nombre'}</span>
        {row.original.playerName && row.original.characterName && <span className="block text-xs text-muted-foreground">{row.original.playerName}</span>}
      </Link>
    ) },
    ...(scope === 'staff' ? [{ id: 'level', header: 'Nivel IC', cell: ({ row }: { row: { original: Row } }) => row.original.staffLevel ?? '—' } as ColumnDef<Row, unknown>] : []),
    { id: 'time', header: 'Tiempo de juego', cell: ({ row }) => <span className="tabular-nums font-medium">{row.original.seconds ? fmtDuration(row.original.seconds) : '0 min'}</span> },
    { id: 'sessions', header: 'Sesiones', cell: ({ row }) => <span className="tabular-nums">{row.original.sessions}</span> },
    { id: 'flags', header: 'Calidad del dato', cell: ({ row }) => (
      <div className="flex flex-wrap gap-1">
        {row.original.online && <Badge variant="success">Conectado</Badge>}
        {row.original.unclosed > 0 && <Badge variant="warning" title="Sesiones sin desconexión registrada (caída del servidor o del bridge): no se suman">{row.original.unclosed} sin cierre</Badge>}
        {row.original.unexpected > 0 && <Badge variant="outline" title="Desconexiones por timeout o crash">{row.original.unexpected} inesperadas</Badge>}
      </div>
    ) },
    { id: 'last', header: 'Última actividad', cell: ({ row }) => row.original.online ? 'Ahora' : fmtDate(row.original.lastSeen) },
  ];
  return (
    <>
      <PageHeader title="Tiempo de juego" description="Calculado con las conexiones y desconexiones reales registradas por intranet_bridge. Las sesiones solapadas se fusionan y las que no tienen cierre no se suman." />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={scope} onValueChange={(v) => { setScope(v as 'players' | 'staff'); table.setState((s) => ({ ...s, page: 1 })); }}>
          <TabsList><TabsTrigger value="players">Jugadores</TabsTrigger><TabsTrigger value="staff">Staff</TabsTrigger></TabsList>
        </Tabs>
        <RangeFilter value={range} onChange={(r) => { setRange(r); table.setState((s) => ({ ...s, page: 1 })); }} />
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Horas totales" value={t ? Math.round(t.seconds / 3600) : null} hint={t ? fmtDuration(t.seconds) : undefined} unavailable="—" />
        <StatCard label={scope === 'staff' ? 'Staff con actividad' : 'Jugadores con actividad'} value={t?.players ?? null} unavailable="—" />
        <StatCard label="Sesiones" value={t?.sessions ?? null} unavailable="—" />
        <StatCard label="Sesiones sin cierre (excluidas)" value={t?.unclosed ?? null} unavailable="—" tone={t && t.unclosed > 0 ? 'warning' : 'default'} />
      </div>
      {q.data?.coverageFrom && <p className="mb-2 text-xs text-muted-foreground">Hay registros desde {fmtDate(q.data.coverageFrom)}. Antes de esa fecha no existe fuente de datos y no se estima nada.{q.data.truncated && ' El período tiene demasiadas sesiones: se muestran las primeras 300.000.'}{!q.data.liveAvailable && ' Sin datos en vivo: las sesiones abiertas no se cuentan.'}</p>}
      {q.data && !q.data.coverageFrom && <p className="mb-2 text-xs text-muted-foreground">Todavía no hay sesiones registradas. Aparecerán cuando intranet_bridge informe conexiones.</p>}
      <DataTable columns={columns} rows={q.data?.items} total={q.data?.total} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} table={table}
        rowKey={(r) => r.identifier} searchPlaceholder="Nombre o identificador…" emptyTitle="Sin actividad en el período" />
      <p className="mt-2 text-xs text-muted-foreground">Total de horas: {t ? fmtNumber(Math.round(t.seconds / 3600)) : '—'} h. Período en hora de Buenos Aires.</p>
    </>
  );
}
