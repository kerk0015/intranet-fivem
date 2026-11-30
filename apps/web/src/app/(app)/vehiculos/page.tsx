'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PageHeader } from '@/components/common';
import { DataTable, useServerTable } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { Input, NativeSelect } from '@/components/ui/input';
import { qs } from '@/lib/api';
import { useApi } from '@/lib/hooks';

interface Row { plate: string; owner: string; ownerName: string | null; type: string; job: string | null; stored: boolean; impounded: boolean; parking: string | null; model: string | null; modelName: string | null; category: string | null; modelHash: string | null }

export default function VehiclesPage() {
  const router = useRouter();
  const table = useServerTable({ sort: 'plate', dir: 'asc' });
  const [category, setCategory] = useState('');
  const [impounded, setImpounded] = useState('');
  const [job, setJob] = useState('');
  const cats = useApi<{ name: string; label: string }[]>(['vehicles', 'categories'], '/vehicles/categories');
  const { state } = table;
  const q = useApi<{ items: Row[]; total: number; imageBaseUrl: string | null }>(['vehicles', state, category, impounded, job],
    `/vehicles${qs({ page: state.page, pageSize: state.pageSize, q: state.q, sort: state.sort, dir: state.dir, category, impounded, job })}`);
  const columns: ColumnDef<Row, unknown>[] = [
    { id: 'plate', header: 'Matrícula', enableSorting: true, cell: ({ row }) => <span className="rounded border border-border bg-muted px-2 py-0.5 font-mono text-xs font-semibold">{row.original.plate}</span> },
    { id: 'model', header: 'Modelo', cell: ({ row }) => row.original.modelName ? <span>{row.original.modelName} <span className="text-xs text-muted-foreground">({row.original.model})</span></span> : <span className="text-muted-foreground" title={`Hash ${row.original.modelHash ?? '—'}`}>Modelo no catalogado</span> },
    { id: 'category', header: 'Categoría', cell: ({ row }) => row.original.category ?? '—' },
    { id: 'owner', header: 'Propietario', enableSorting: true, cell: ({ row }) => row.original.ownerName ?? <span className="font-mono text-xs">{row.original.owner.slice(0, 12)}…</span> },
    { id: 'type', header: 'Tipo', enableSorting: true, cell: ({ row }) => row.original.type },
    { id: 'job', header: 'Facción', enableSorting: true, cell: ({ row }) => row.original.job ?? '—' },
    { id: 'state', header: 'Estado', cell: ({ row }) => <div className="flex gap-1">{row.original.stored ? <Badge variant="secondary">Guardado</Badge> : <Badge variant="outline">Fuera</Badge>}{row.original.impounded && <Badge variant="destructive">Incautado</Badge>}</div> },
    { id: 'parking', header: 'Garaje', cell: ({ row }) => row.original.parking ?? '—' },
  ];
  return (
    <>
      <PageHeader title="Vehículos" description="owned_vehicles con modelo resuelto por hash (joaat) contra el catálogo vehicles." />
      <DataTable columns={columns} rows={q.data?.items} total={q.data?.total} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} table={table}
        searchPlaceholder="Matrícula, propietario, modelo o identifier…" rowKey={(r) => r.plate} onRowClick={(r) => router.push(`/vehiculos/${encodeURIComponent(r.plate)}`)}
        toolbar={<>
          <NativeSelect aria-label="Categoría" className="w-40" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Todas las categorías</option>{cats.data?.map((c) => <option key={c.name} value={c.name}>{c.label}</option>)}</NativeSelect>
          <NativeSelect aria-label="Incautación" className="w-40" value={impounded} onChange={(e) => setImpounded(e.target.value)}><option value="">Incautación: todos</option><option value="true">Incautados</option><option value="false">No incautados</option></NativeSelect>
          <Input aria-label="Facción" placeholder="Facción (job)" className="w-36" value={job} onChange={(e) => setJob(e.target.value.trim())} />
        </>} />
    </>
  );
}
