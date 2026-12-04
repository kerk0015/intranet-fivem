'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { Plus, TriangleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { PageHeader, QueryState, Section, SourceBadge } from '@/components/common';
import { DataTable } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { fmtDay } from '@/lib/format';
import { useApi, useCan } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

interface MafiaRow { source: string; id: number; name: string; displayName: string; level: number | null; expirationDate: string | null; expired: boolean; members: number; bosses: { identifier: string | null; name: string | null }[]; inconsistencies: number; online: number | null; discordRole: string | null; strike: string | null }
interface Resp { systems: { source: string; exists: boolean; rows: number }[]; liveAvailable: boolean; items: MafiaRow[] }

export default function MafiasPage() {
  const can = useCan();
  const router = useRouter();
  const q = useApi<Resp>(['mafias'], '/mafias');
  const columns: ColumnDef<MafiaRow, unknown>[] = [
    { id: 'name', header: 'Organización', cell: ({ row }) => <div><p className="font-medium">{row.original.displayName}</p><p className="text-[11px] text-muted-foreground">{row.original.source}</p></div> },
    { id: 'level', header: 'Nivel', cell: ({ row }) => row.original.level ?? '—' },
    { id: 'status', header: 'Estado', cell: ({ row }) => row.original.expired ? <Badge variant="destructive">Vencida</Badge> : <Badge variant="success">Activa</Badge> },
    { id: 'exp', header: 'Vencimiento', cell: ({ row }) => fmtDay(row.original.expirationDate) },
    { id: 'boss', header: 'Jefes (rank 1)', cell: ({ row }) => row.original.bosses.length ? row.original.bosses.map((b) => b.name ?? b.identifier).join(', ') : <span className="text-warning">Sin jefe registrado</span> },
    { id: 'members', header: 'Miembros', cell: ({ row }) => row.original.members },
    { id: 'online', header: 'Conectados', cell: ({ row }) => row.original.online ?? '—' },
    { id: 'warn', header: 'Advertencias', cell: ({ row }) => <div className="flex gap-1">{row.original.strike && <Badge variant="warning">Strike: {row.original.strike}</Badge>}{row.original.inconsistencies > 0 && <Badge variant="warning"><TriangleAlert />{row.original.inconsistencies} inconsistencias</Badge>}</div> },
  ];
  return (
    <>
      <PageHeader title="Mafias" description="Organizaciones ilegales leídas desde los sistemas existentes, cada uno con su adaptador independiente." actions={<div className="flex items-center gap-2">{q.data && <SourceBadge live={q.data.liveAvailable} />}{can('mafias.create') && <Button size="sm" asChild><Link href="/mafias/nueva"><Plus /> Crear nueva mafia</Link></Button>}</div>} />
      <QueryState query={q}>
        {(d) => (
          <div className="grid gap-4">
            <Section title="Sistemas detectados" description="Se considera activo el sistema con registros. mrv_mafias además tiene su stash en ox_inventory.">
              <div className="flex flex-wrap gap-2">{d.systems.map((s) => <Badge key={s.source} variant={s.rows > 0 ? 'success' : 'secondary'}>{s.source}: {s.exists ? `${s.rows} registros` : 'no existe'}</Badge>)}</div>
            </Section>
            <DataTable columns={columns} rows={d.items} rowKey={(r) => `${r.source}:${r.id}`} onRowClick={(r) => router.push(`/mafias/${r.source}/${r.id}`)} emptyTitle="No hay mafias registradas" />
          </div>
        )}
      </QueryState>
    </>
  );
}
