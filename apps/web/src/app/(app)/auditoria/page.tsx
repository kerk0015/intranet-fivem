'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Mono, PageHeader } from '@/components/common';
import { DataTable, useServerTable } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, SheetContent } from '@/components/ui/dialog';
import { Input, NativeSelect } from '@/components/ui/input';
import { api, ApiError, qs } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';

type Row = Record<string, unknown> & { id: number; created_at: string };
const SOURCES: Record<string, string> = { intranet: 'Intranet (inmutable)', admin_action_logs: 'admin_action_logs (FiveM)', bm_ban_logs: 'bm_ban_logs (FiveM)', fivem_events: 'fivem_events (FiveM)', audit_logs: 'audit_logs (legacy)' };

function pretty(v: unknown) {
  if (v === null || v === undefined) return '—';
  try { return JSON.stringify(typeof v === 'string' ? JSON.parse(v) : v, null, 2); } catch { return String(v); }
}

export default function AuditPage() {
  const table = useServerTable();
  const [source, setSource] = useState('intranet');
  const [status, setStatus] = useState('');
  const [mod, setMod] = useState('');
  const [entity, setEntity] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const isoDay = (d: string, end = false) => (d ? new Date(`${d}T${end ? '23:59:59' : '00:00:00'}`).toISOString() : '');
  const [open, setOpen] = useState<Row | null>(null);
  const [verifying, setVerifying] = useState(false);
  const { state } = table;
  const intra = source === 'intranet';
  const q = useApi<{ items: Row[]; total: number; modules?: string[] }>(['audit', source, state, status, mod, entity, from, to], `/audit${qs({ source, page: state.page, pageSize: state.pageSize, q: state.q, status: intra ? status : '', module: intra ? mod : '', entity: intra && entity.trim() ? entity.trim() : '', from: intra ? isoDay(from) : '', to: intra ? isoDay(to, true) : '' })}`);
  const verify = async () => {
    setVerifying(true);
    try {
      const r = await api<{ records: number; valid: boolean; brokenAt: number | null }>('/audit/verify');
      if (r.valid) toast.success(`Cadena íntegra: ${r.records} registros verificados.`);
      else toast.error(`Cadena alterada a partir del registro #${r.brokenAt}.`);
    } catch (e) { toast.error(e instanceof ApiError ? e.message : 'No se pudo verificar.'); }
    finally { setVerifying(false); }
  };
  const intranetCols: ColumnDef<Row, unknown>[] = [
    { id: 'date', header: 'Fecha', cell: ({ row }) => fmtDate(row.original.created_at, { dateStyle: 'short', timeStyle: 'medium' }) },
    { id: 'actor', header: 'Responsable', cell: ({ row }) => String(row.original['actor_label'] ?? 'Sistema') },
    { id: 'action', header: 'Acción', cell: ({ row }) => <Mono>{String(row.original['action'])}</Mono> },
    { id: 'module', header: 'Módulo', cell: ({ row }) => <Badge variant="secondary">{String(row.original['module'])}</Badge> },
    { id: 'entity', header: 'Entidad', cell: ({ row }) => row.original['entity_id'] ? <span className="text-xs">{String(row.original['entity_type'])}: {String(row.original['entity_id']).slice(0, 24)}</span> : '—' },
    { id: 'reason', header: 'Motivo', cell: ({ row }) => <span className="line-clamp-1 max-w-xs">{String(row.original['reason'] ?? '—')}</span> },
    { id: 'status', header: 'Estado', cell: ({ row }) => <Badge variant={row.original['status'] === 'success' ? 'success' : 'destructive'}>{String(row.original['status'])}</Badge> },
  ];
  const genericCols: ColumnDef<Row, unknown>[] = [
    { id: 'date', header: 'Fecha', cell: ({ row }) => fmtDate(row.original.created_at) },
    { id: 'actor', header: 'Responsable', cell: ({ row }) => String(row.original['actor'] ?? '—') },
    { id: 'action', header: 'Acción', cell: ({ row }) => <Mono>{String(row.original['action'] ?? '—')}</Mono> },
    { id: 'target', header: 'Objetivo', cell: ({ row }) => String(row.original['target'] ?? row.original['ban_id'] ?? '—') },
  ];
  return (
    <>
      <PageHeader title="Auditoría" description="Eventos administrativos centralizados sin perder su origen. Los registros de la intranet son inmutables (triggers) y encadenados por hash; ni un CEO puede borrarlos. Las consultas quedan auditadas."
        actions={<Button variant="outline" onClick={() => void verify()} loading={verifying}><ShieldCheck /> Verificar integridad</Button>} />
      <DataTable columns={source === 'intranet' ? intranetCols : genericCols} rows={q.data?.items} total={q.data?.total} loading={q.isLoading} error={q.error} table={table}
        searchPlaceholder="Responsable, acción, entidad, motivo o ID de correlación…" rowKey={(r) => `${source}:${r.id}`} onRowClick={setOpen}
        toolbar={<>
          <NativeSelect aria-label="Fuente" className="w-56" value={source} onChange={(e) => { setSource(e.target.value); table.setState((s) => ({ ...s, page: 1 })); }}>{Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect>
          {source === 'intranet' && <NativeSelect aria-label="Estado" className="w-36" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Todos</option><option value="success">Éxito</option><option value="failure">Fallo</option><option value="denied">Denegado</option></NativeSelect>}
          {source === 'intranet' && <NativeSelect aria-label="Categoría" className="w-40" value={mod} onChange={(e) => setMod(e.target.value)}><option value="">Todas las categorías</option>{q.data?.modules?.map((m) => <option key={m} value={m}>{m}</option>)}</NativeSelect>}
          {source === 'intranet' && <Input aria-label="Personaje o entidad" placeholder="Identificador / entidad exacta" className="h-9 w-56 font-mono text-xs" value={entity} onChange={(e) => setEntity(e.target.value)} />}
          {source === 'intranet' && <><Input type="date" aria-label="Desde" className="h-9 w-36" value={from} onChange={(e) => setFrom(e.target.value)} /><Input type="date" aria-label="Hasta" className="h-9 w-36" value={to} onChange={(e) => setTo(e.target.value)} /></>}
        </>} />
      {open && (
        <Dialog open onOpenChange={(o) => { if (!o) setOpen(null); }}>
          <SheetContent title={`Registro #${open.id}`} description={SOURCES[source]}>
            <dl className="grid gap-3 text-sm">{Object.entries(open).map(([k, v]) => (
              <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd><pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all rounded bg-muted/40 p-2 font-mono text-xs">{k.endsWith('_at') ? fmtDate(v as string, { dateStyle: 'medium', timeStyle: 'medium' }) : pretty(v)}</pre></dd></div>
            ))}</dl>
          </SheetContent>
        </Dialog>
      )}
    </>
  );
}
