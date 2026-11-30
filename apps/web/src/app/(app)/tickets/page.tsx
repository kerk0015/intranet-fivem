'use client';
import { TICKET_STATUSES, TICKET_STATUS_LABELS } from '@intranet/shared';
import type { ColumnDef } from '@tanstack/react-table';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { SimpleBarChart } from '@/components/charts';
import { PageHeader, QueryState, Section, StatCard } from '@/components/common';
import { DataTable, useServerTable } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { NativeSelect } from '@/components/ui/input';
import { Switch } from '@/components/ui/misc';
import { qs } from '@/lib/api';
import { fmtDate, fmtDuration } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Row { ticket_id: string; username: string | null; category: string; status: string; botStatus: string; priority: string; escalationLevel: number; assignedTo: string | null; created_at: string; closed_at: string | null }
interface Stats { volume: { day: string; opened: number; closed: number }[]; byCategory: { category: string; count: number }[]; resolution: { avg_minutes: number | null; avg_first_response_minutes: number | null; closed: number } | null; ratings: { avg: number | null; count: number } | null; byStaff: { staff_discord_id: string; closed: number; name: string | null }[] }

const PRIORITY: Record<string, { label: string; variant: 'secondary' | 'outline' | 'warning' | 'destructive' }> = { low: { label: 'Baja', variant: 'secondary' }, normal: { label: 'Normal', variant: 'outline' }, high: { label: 'Alta', variant: 'warning' }, urgent: { label: 'Urgente', variant: 'destructive' } };

function TicketsInner() {
  const router = useRouter();
  const params = useSearchParams();
  const table = useServerTable();
  const [status, setStatus] = useState('');
  const [mine, setMine] = useState(false);
  const categoria = params.get('categoria') ?? '';
  const { state } = table;
  const q = useApi<{ items: Row[]; total: number }>(['tickets', state, status, mine, categoria], `/tickets${qs({ page: state.page, pageSize: state.pageSize, q: state.q, status, mine: mine ? 'true' : '', categoria })}`, { refetchInterval: 30_000 });
  const stats = useApi<Stats>(['tickets', 'stats'], '/tickets/stats?range=month');
  const columns: ColumnDef<Row, unknown>[] = [
    { id: 'id', header: 'Ticket', cell: ({ row }) => <span className="font-mono text-xs">{row.original.ticket_id}</span> },
    { id: 'user', header: 'Usuario', cell: ({ row }) => row.original.username ?? '—' },
    { id: 'cat', header: 'Categoría', cell: ({ row }) => <Badge variant="outline">{row.original.category}</Badge> },
    { id: 'prio', header: 'Prioridad', cell: ({ row }) => <Badge variant={PRIORITY[row.original.priority]?.variant ?? 'outline'}>{PRIORITY[row.original.priority]?.label ?? row.original.priority}</Badge> },
    { id: 'status', header: 'Estado', cell: ({ row }) => <div className="flex gap-1"><Badge variant={['closed', 'resolved'].includes(row.original.status) ? 'secondary' : row.original.status === 'escalated' ? 'warning' : 'default'}>{TICKET_STATUS_LABELS[row.original.status as keyof typeof TICKET_STATUS_LABELS] ?? row.original.status}</Badge>{row.original.escalationLevel > 0 && <Badge variant="warning">Nivel {row.original.escalationLevel}</Badge>}</div> },
    { id: 'assigned', header: 'Asignado', cell: ({ row }) => row.original.assignedTo ?? '—' },
    { id: 'created', header: 'Creado', cell: ({ row }) => fmtDate(row.original.created_at) },
  ];
  return (
    <>
      <PageHeader title={categoria ? `Tickets · ${categoria}` : 'Tickets y reportes'} description="Tickets del bot de Discord con el flujo de trabajo de la intranet (asignación, prioridad, escalado, notas internas y evaluación)." />
      <QueryState query={stats} skeleton={null}>
        {(s) => (
          <div className="mb-4 grid gap-3 lg:grid-cols-[repeat(3,minmax(0,1fr))_2fr]">
            <StatCard label="Cerrados (30 días)" value={Number(s.resolution?.closed ?? 0)} />
            <StatCard label="Tiempo medio de resolución" value={s.resolution?.avg_minutes ?? null} hint={s.resolution?.avg_minutes ? fmtDuration(Number(s.resolution.avg_minutes) * 60) : undefined} unavailable="Sin tickets cerrados" />
            <StatCard label="Evaluación media" value={s.ratings?.avg ? Number(s.ratings.avg) : null} hint={`${s.ratings?.count ?? 0} evaluaciones`} unavailable="Sin evaluaciones" />
            <Section title="Volumen (30 días)"><SimpleBarChart height={140} data={s.volume.map((v) => ({ ...v, opened: Number(v.opened), closed: Number(v.closed) }))} x="day" xFormat={(v) => v.slice(5)} series={[{ key: 'opened', label: 'Abiertos' }, { key: 'closed', label: 'Cerrados' }]} /></Section>
          </div>
        )}
      </QueryState>
      <DataTable columns={columns} rows={q.data?.items} total={q.data?.total} loading={q.isLoading} error={q.error} table={table} searchPlaceholder="ID, usuario o categoría…"
        rowKey={(r) => r.ticket_id} onRowClick={(r) => router.push(`/tickets/${encodeURIComponent(r.ticket_id)}`)}
        toolbar={<>
          <NativeSelect aria-label="Estado" className="w-40" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Todos los estados</option>{TICKET_STATUSES.map((s) => <option key={s} value={s}>{TICKET_STATUS_LABELS[s]}</option>)}</NativeSelect>
          <label className="flex items-center gap-2 text-sm"><Switch checked={mine} onCheckedChange={setMine} /> Asignados a mí</label>
        </>} />
    </>
  );
}

export default function TicketsPage() {
  return <Suspense fallback={null}><TicketsInner /></Suspense>;
}
