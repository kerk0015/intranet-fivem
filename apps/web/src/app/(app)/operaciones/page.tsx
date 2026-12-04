'use client';
import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader } from '@/components/common';
import { DataTable } from '@/components/data-table';
import { OP_KIND_LABEL, OpStatus } from '@/components/op-status';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { qs } from '@/lib/api';
import { fmtDate, fmtNumber } from '@/lib/format';
import { useApi, useRealtimeInvalidate } from '@/lib/hooks';

interface Row {
  id: number; kind: string; identifier: string; character_name: string | null; status: string; amount: string | number | null; balance_before: string | number | null; balance_after: string | number | null;
  plate: string | null; model: string | null; reason: string; error: string | null; created_at: string; finished_at: string | null; requested_by: string | null;
}

function detail(r: Row): string {
  switch (r.kind) {
    case 'coins': return `${fmtNumber(r.amount)} coins${r.balance_before !== null ? ` (${fmtNumber(r.balance_before)} → ${fmtNumber(r.balance_after)})` : ''}`;
    case 'vehicle': return `${r.model ?? '—'} · ${r.plate ?? '—'}`;
    case 'jail': return `${r.amount ?? '?'} min`;
    case 'staff_rank': return `Nivel ${r.amount ?? '?'}`;
    default: return '—';
  }
}

export default function OperationsPage() {
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const q = useApi<{ items: Row[]; total: number }>(['operations', kind, status, page], `/characters/operations/list${qs({ kind, status, page })}`);
  useRealtimeInvalidate(['action:update', 'operation:update'], [['operations']]);
  const pages = Math.max(1, Math.ceil((q.data?.total ?? 0) / 50));
  const columns: ColumnDef<Row, unknown>[] = [
    { id: 'when', header: 'Solicitada', cell: ({ row }) => fmtDate(row.original.created_at) },
    { id: 'kind', header: 'Operación', cell: ({ row }) => OP_KIND_LABEL[row.original.kind] ?? row.original.kind },
    { id: 'char', header: 'Personaje', cell: ({ row }) => <Link className="hover:underline" href={`/jugadores/${row.original.identifier}`}>{row.original.character_name ?? `${row.original.identifier.slice(0, 10)}…`}</Link> },
    { id: 'detail', header: 'Detalle', cell: ({ row }) => <span className="text-sm">{detail(row.original)}</span> },
    { id: 'status', header: 'Resultado en FiveM', cell: ({ row }) => <div><OpStatus status={row.original.status} />{row.original.error && <p className="mt-1 max-w-xs text-xs text-muted-foreground">{row.original.error}</p>}</div> },
    { id: 'by', header: 'Staff', cell: ({ row }) => row.original.requested_by ?? '—' },
    { id: 'reason', header: 'Motivo', cell: ({ row }) => <span className="line-clamp-2 max-w-xs text-xs">{row.original.reason}</span> },
  ];
  return (
    <>
      <PageHeader title="Operaciones sobre personajes" description="Coins, limpiezas de inventario, entregas de vehículos, prisión y rangos IC. El estado es el resultado real informado por FiveM." />
      <DataTable columns={columns} rows={q.data?.items} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={(r) => String(r.id)} emptyTitle="Sin operaciones"
        toolbar={<>
          <NativeSelect aria-label="Tipo" className="w-52" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }}>
            <option value="">Todas</option>{['coins', 'clear_inventory', 'vehicle', 'jail', 'unjail', 'staff_rank'].map((k) => <option key={k} value={k}>{OP_KIND_LABEL[k]}</option>)}
          </NativeSelect>
          <NativeSelect aria-label="Estado" className="w-44" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">Todos los estados</option><option value="pending">Pendientes</option><option value="completed">Completadas</option><option value="failed">Fallidas</option><option value="expired">Sin confirmar</option>
          </NativeSelect>
        </>} />
      <div className="mt-3 flex items-center justify-end gap-2 text-sm">
        <span className="text-muted-foreground">Página {page} de {pages} · {fmtNumber(q.data?.total ?? 0)} operaciones</span>
        <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Anterior</Button>
        <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Siguiente</Button>
      </div>
    </>
  );
}
