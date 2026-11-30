'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { qs } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { PageHeader, QueryState } from './common';
import { DataTable, useServerTable } from './data-table';
import { Badge } from './ui/badge';
import { NativeSelect } from './ui/input';

export interface SanctionRow {
  source: string; source_id: string; type: string; target_identifier: string | null; target_name: string | null; staff_name: string | null; reason: string | null;
  created_at: string | null; expires_at: string | null; permanent: number; duration_label: string | null; status: string; revoked_by: string | null; revoked_at: string | null;
}

export const STATUS_BADGE: Record<string, { label: string; variant: 'destructive' | 'secondary' | 'success' | 'warning' | 'outline' }> = {
  active: { label: 'Activa', variant: 'destructive' }, expired: { label: 'Vencida', variant: 'secondary' }, revoked: { label: 'Revocada', variant: 'success' }, applied: { label: 'Aplicada', variant: 'outline' },
};
const TYPE_LABEL: Record<string, string> = { ban: 'Baneo', warn: 'Advertencia', community_service: 'Servicio comunitario', ck: 'CK', mute: 'Silencio', kick: 'Expulsión' };

export function SanctionsList({ title, description, fixedType }: { title: string; description: string; fixedType?: string }) {
  const router = useRouter();
  const table = useServerTable();
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [type, setType] = useState(fixedType ?? '');
  const systems = useApi<{ source: string; total: number; active: number; lastRecord: string | null; autoIncrement: number | null }[]>(['sanctions', 'systems'], '/sanctions/systems');
  const { state } = table;
  const q = useApi<{ items: SanctionRow[]; total: number }>(['sanctions', state, status, source, type], `/sanctions${qs({ page: state.page, pageSize: state.pageSize, q: state.q, dir: state.dir, status, source, type })}`);
  const columns: ColumnDef<SanctionRow, unknown>[] = [
    { id: 'id', header: 'Expediente', cell: ({ row }) => <span className="font-mono text-xs">{row.original.source}#{row.original.source_id}</span> },
    { id: 'type', header: 'Tipo', cell: ({ row }) => <Badge variant="outline">{TYPE_LABEL[row.original.type] ?? row.original.type}</Badge> },
    { id: 'target', header: 'Jugador', cell: ({ row }) => row.original.target_name ?? (row.original.target_identifier ? <span className="font-mono text-xs">{row.original.target_identifier.slice(0, 20)}</span> : '—') },
    { id: 'staff', header: 'Staff', cell: ({ row }) => row.original.staff_name ?? '—' },
    { id: 'reason', header: 'Motivo', cell: ({ row }) => <span className="line-clamp-1 max-w-xs">{row.original.reason ?? '—'}</span> },
    { id: 'date', header: 'Fecha', cell: ({ row }) => fmtDate(row.original.created_at) },
    { id: 'duration', header: 'Duración / vencimiento', cell: ({ row }) => row.original.permanent ? 'Permanente' : row.original.duration_label ?? fmtDate(row.original.expires_at) },
    { id: 'status', header: 'Estado', cell: ({ row }) => { const s = STATUS_BADGE[row.original.status] ?? { label: row.original.status, variant: 'secondary' as const }; return <Badge variant={s.variant}>{s.label}</Badge>; } },
  ];
  return (
    <>
      <PageHeader title={title} description={description} />
      <QueryState query={systems} skeleton={null}>
        {(sys) => (
          <div className="mb-4 flex flex-wrap gap-2 text-xs">
            {sys.map((s) => <Badge key={s.source} variant={s.total ? 'default' : 'secondary'} title={s.lastRecord ? `Último registro: ${fmtDate(s.lastRecord)}` : 'Sin registros'}>{s.source}: {s.total} ({s.active} activas){s.total === 0 && s.autoIncrement && s.autoIncrement > 1 ? ` · AI=${s.autoIncrement}` : ''}</Badge>)}
          </div>
        )}
      </QueryState>
      <DataTable columns={columns} rows={q.data?.items} total={q.data?.total} loading={q.isLoading} error={q.error} table={table} searchPlaceholder="Jugador, Staff, motivo o ID…"
        rowKey={(r) => `${r.source}:${r.source_id}`} onRowClick={(r) => router.push(`/sanciones/${r.source}/${encodeURIComponent(r.source_id)}`)}
        toolbar={<>
          {!fixedType && <NativeSelect aria-label="Tipo" className="w-44" value={type} onChange={(e) => setType(e.target.value)}><option value="">Todos los tipos</option>{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect>}
          <NativeSelect aria-label="Estado" className="w-36" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Todos</option><option value="active">Activas</option><option value="expired">Vencidas</option><option value="revoked">Revocadas</option></NativeSelect>
          <NativeSelect aria-label="Fuente" className="w-44" value={source} onChange={(e) => setSource(e.target.value)}><option value="">Todas las fuentes</option>{['bm_bans', 'fivem_bans', 'bans', 'sanctions', 'communityservice', 'ck_logs'].map((s) => <option key={s} value={s}>{s}</option>)}</NativeSelect>
        </>} />
    </>
  );
}
