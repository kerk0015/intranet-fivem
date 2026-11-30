'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { Lock, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PageHeader } from '@/components/common';
import { DataTable } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/misc';
import { fmtDate } from '@/lib/format';
import { useAction, useApi, useCan } from '@/lib/hooks';

interface Case { id: number; title: string; subject_identifier: string | null; status: string; confidential: number; assignee: string | null; creator: string; updated_at: string }
const STATUS: Record<string, string> = { open: 'Abierto', investigating: 'En investigación', resolved: 'Resuelto', archived: 'Archivado' };

export default function CasesPage() {
  const router = useRouter();
  const can = useCan();
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: '', summary: '', subjectIdentifier: '', assigneeId: 0, confidential: true });
  const q = useApi<Case[]>(['cases', status], `/cases${status ? `?status=${status}` : ''}`);
  const staff = useApi<{ items: { id: number; displayName: string; status: string }[] }>(['staff'], can('cases.manage') ? '/staff' : null);
  const create = useAction<Record<string, unknown>, { id: number }>({ path: '/cases', invalidate: [['cases']], success: 'Expediente creado', onSuccess: (r) => router.push(`/expedientes/${r.id}`) });
  const columns: ColumnDef<Case, unknown>[] = [
    { id: 'id', header: '#', cell: ({ row }) => row.original.id },
    { id: 'title', header: 'Título', cell: ({ row }) => <span className="flex items-center gap-1.5 font-medium">{row.original.confidential ? <Lock className="size-3.5 text-warning" /> : null}{row.original.title}</span> },
    { id: 'status', header: 'Estado', cell: ({ row }) => <Badge variant={row.original.status === 'resolved' ? 'success' : row.original.status === 'archived' ? 'secondary' : 'warning'}>{STATUS[row.original.status]}</Badge> },
    { id: 'assignee', header: 'Responsable', cell: ({ row }) => row.original.assignee ?? '—' },
    { id: 'creator', header: 'Creado por', cell: ({ row }) => row.original.creator },
    { id: 'updated', header: 'Actualizado', cell: ({ row }) => fmtDate(row.original.updated_at) },
  ];
  return (
    <>
      <PageHeader title="Expedientes" description="Investigaciones y expedientes internos. Los confidenciales solo son visibles para su creador, el responsable y quienes gestionan expedientes."
        actions={can('cases.manage') && <Button onClick={() => setOpen(true)}><Plus /> Nuevo expediente</Button>} />
      <DataTable columns={columns} rows={q.data} loading={q.isLoading} error={q.error} rowKey={(r) => String(r.id)} onRowClick={(r) => router.push(`/expedientes/${r.id}`)} emptyTitle="Sin expedientes"
        toolbar={<NativeSelect aria-label="Estado" className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Todos</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect>} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Nuevo expediente">
          <div className="grid gap-3">
            <Field label="Título"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <Field label="Resumen"><Textarea value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field>
            <Field label="Jugador involucrado (identifier, opcional)"><Input value={f.subjectIdentifier} onChange={(e) => setF({ ...f, subjectIdentifier: e.target.value.trim().toLowerCase() })} /></Field>
            <Field label="Responsable"><NativeSelect value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: Number(e.target.value) })}><option value={0}>Sin asignar</option>{staff.data?.items.filter((s) => s.status === 'active').map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}</NativeSelect></Field>
            <label className="flex items-center gap-2 text-sm"><Switch checked={f.confidential} onCheckedChange={(c) => setF({ ...f, confidential: c })} /> Confidencial</label>
            <Button loading={create.isPending} disabled={f.title.trim().length < 3 || f.summary.trim().length < 5 || (f.subjectIdentifier !== '' && !/^[0-9a-f]{40}$/.test(f.subjectIdentifier))}
              onClick={() => create.mutate({ title: f.title, summary: f.summary, subjectIdentifier: f.subjectIdentifier || null, subjectUserId: null, assigneeId: f.assigneeId || null, confidential: f.confidential })}>Crear</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
