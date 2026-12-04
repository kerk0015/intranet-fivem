'use client';
import { REPORT_STATUSES, REPORT_STATUS_LABELS, type ReportStatus } from '@intranet/shared';
import type { ColumnDef } from '@tanstack/react-table';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PageHeader, SourceBadge, StatCard } from '@/components/common';
import { DataTable, useServerTable } from '@/components/data-table';
import { REPORT_VARIANT } from '@/components/op-status';
import { Badge } from '@/components/ui/badge';
import { NativeSelect } from '@/components/ui/input';
import { Switch } from '@/components/ui/misc';
import { qs } from '@/lib/api';
import { fmtDate, fmtRelative } from '@/lib/format';
import { useApi, useRealtimeInvalidate } from '@/lib/hooks';

interface Row {
  id: number; reporter_name: string | null; character_name: string | null; reporter_server_id: number | null; category: string | null; message: string;
  status: ReportStatus; assigned_name: string | null; ingame_staff_name: string | null; created_at: string;
}
interface List { items: Row[]; total: number; counts: Record<ReportStatus, number>; categories: string[] }

export default function ReportsPage() {
  const router = useRouter();
  const table = useServerTable();
  const [status, setStatus] = useState('open');
  const [category, setCategory] = useState('');
  const [mine, setMine] = useState(false);
  const { state } = table;
  const q = useApi<List>(['reports', state, status, category, mine], `/reports${qs({ page: state.page, pageSize: state.pageSize, q: state.q, status, category, mine: mine ? 'true' : '' })}`);
  useRealtimeInvalidate(['report:update'], [['reports']]);
  const c = q.data?.counts;
  const columns: ColumnDef<Row, unknown>[] = [
    { id: 'id', header: '#', cell: ({ row }) => <span className="font-mono text-xs">{row.original.id}</span> },
    { id: 'player', header: 'Jugador', cell: ({ row }) => <div className="min-w-32"><div className="font-medium">{row.original.reporter_name ?? '—'}</div><div className="text-xs text-muted-foreground">{row.original.character_name ?? 'Personaje desconocido'}{row.original.reporter_server_id ? ` · ID ${row.original.reporter_server_id}` : ''}</div></div> },
    { id: 'cat', header: 'Categoría', cell: ({ row }) => row.original.category ? <Badge variant="outline">{row.original.category}</Badge> : '—' },
    { id: 'msg', header: 'Mensaje', cell: ({ row }) => <span className="line-clamp-2 max-w-md text-sm">{row.original.message}</span> },
    { id: 'status', header: 'Estado', cell: ({ row }) => <Badge variant={REPORT_VARIANT[row.original.status]}>{REPORT_STATUS_LABELS[row.original.status]}</Badge> },
    { id: 'assigned', header: 'Atiende', cell: ({ row }) => row.original.assigned_name ?? (row.original.ingame_staff_name ? `${row.original.ingame_staff_name} (en juego)` : '—') },
    { id: 'created', header: 'Recibido', cell: ({ row }) => <span title={fmtDate(row.original.created_at)}>{fmtRelative(row.original.created_at)}</span> },
  ];
  return (
    <>
      <PageHeader title="Reportes en vivo" description="Reportes enviados con /report dentro del juego, recibidos en tiempo real a través de intranet_bridge." actions={<SourceBadge live />} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {REPORT_STATUSES.map((s) => <StatCard key={s} label={REPORT_STATUS_LABELS[s]} value={c ? c[s] : null} unavailable="—" />)}
      </div>
      <DataTable columns={columns} rows={q.data?.items} total={q.data?.total} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} table={table}
        searchPlaceholder="Jugador, personaje o texto…" rowKey={(r) => String(r.id)} onRowClick={(r) => router.push(`/reportes/${r.id}`)}
        emptyTitle="Sin reportes" emptyDescription="Cuando un jugador use /report aparecerá aquí al instante. Si nunca llegan, verifica que el recurso de reportes tenga el parche de integración."
        toolbar={<>
          <NativeSelect aria-label="Estado" className="w-44" value={status} onChange={(e) => { setStatus(e.target.value); table.setState((s) => ({ ...s, page: 1 })); }}>
            <option value="open">Abiertos</option><option value="">Todos</option>
            {REPORT_STATUSES.map((s) => <option key={s} value={s}>{REPORT_STATUS_LABELS[s]}</option>)}
          </NativeSelect>
          <NativeSelect aria-label="Categoría" className="w-40" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Todas las categorías</option>{q.data?.categories.map((x) => <option key={x} value={x}>{x}</option>)}
          </NativeSelect>
          <label className="flex items-center gap-2 text-sm"><Switch checked={mine} onCheckedChange={setMine} /> Asignados a mí</label>
        </>} />
    </>
  );
}
