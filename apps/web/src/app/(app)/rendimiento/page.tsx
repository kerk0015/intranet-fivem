'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { SimpleBarChart } from '@/components/charts';
import { PageHeader, QueryState, Section } from '@/components/common';
import { DataTable } from '@/components/data-table';
import { RangeFilter, rangeQs, type Range } from '@/components/range-filter';
import { useApi } from '@/lib/hooks';

interface Row { userId: number; name: string; grade: string; dutyHours: number; ticketsClosed: number | null; points: number | null; evaluationAvg: number | null; evaluations: number; intranetActions: number }

export default function PerformancePage() {
  const router = useRouter();
  const [range, setRange] = useState<Range>({ range: 'month' });
  const q = useApi<{ items: Row[] }>(['performance', range], `/performance${rangeQs(range)}`);
  const columns: ColumnDef<Row, unknown>[] = [
    { id: 'name', header: 'Miembro', cell: ({ row }) => <div><p className="font-medium">{row.original.name}</p><p className="text-xs text-muted-foreground">{row.original.grade}</p></div> },
    { id: 'hours', header: 'Horas de servicio', cell: ({ row }) => row.original.dutyHours.toFixed(1) },
    { id: 'tickets', header: 'Tickets cerrados', cell: ({ row }) => row.original.ticketsClosed ?? <span className="text-muted-foreground" title="Requiere Discord vinculado">—</span> },
    { id: 'points', header: 'Puntos', cell: ({ row }) => row.original.points ?? '—' },
    { id: 'eval', header: 'Evaluación media', cell: ({ row }) => row.original.evaluationAvg !== null ? `${row.original.evaluationAvg} / 5 (${row.original.evaluations})` : '—' },
    { id: 'actions', header: 'Acciones en la intranet', cell: ({ row }) => row.original.intranetActions },
  ];
  return (
    <>
      <PageHeader title="Rendimiento del Staff" description="Horas (bitácoras sin solapamientos), tickets, puntos, evaluaciones y acciones administrativas." actions={<RangeFilter value={range} onChange={setRange} />} />
      <QueryState query={q}>
        {(d) => (
          <div className="grid gap-4">
            <Section title="Horas de servicio por miembro">
              <SimpleBarChart layout="horizontal-bars" height={Math.max(200, d.items.length * 28)} data={d.items.slice(0, 25).map((r) => ({ name: r.name, horas: r.dutyHours }))} x="name" series={[{ key: 'horas', label: 'Horas' }]} />
            </Section>
            <DataTable columns={columns} rows={d.items} rowKey={(r) => String(r.userId)} onRowClick={(r) => router.push(`/staff/${r.userId}`)} />
          </div>
        )}
      </QueryState>
    </>
  );
}
