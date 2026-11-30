'use client';
import { Megaphone, Plus } from 'lucide-react';
import { useState } from 'react';
import { ConfirmReason } from '@/components/confirm';
import { EmptyState, PageHeader, QueryState } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/misc';
import { fmtDate, GRADE_LABEL } from '@/lib/format';
import { useAction, useApi, useCan } from '@/lib/hooks';

interface Ann { id: number; title: string; body: string; priority: string; is_direction: number; audience: string; department: string | null; min_grade: number | null; requires_ack: number; published_at: string; author: string; read_at: string | null; acknowledged_at: string | null; ack_count: number }
const PRIO: Record<string, { label: string; variant: 'secondary' | 'outline' | 'warning' | 'destructive' }> = { low: { label: 'Baja', variant: 'secondary' }, normal: { label: 'Normal', variant: 'outline' }, high: { label: 'Alta', variant: 'warning' }, critical: { label: 'Crítica', variant: 'destructive' } };

function Publish({ onClose }: { onClose: () => void }) {
  const can = useCan();
  const depts = useApi<{ id: number; name: string }[]>(['departments'], '/departments');
  const [f, setF] = useState({ title: '', body: '', priority: 'normal', isDirection: false, audience: 'all', departmentId: 0, minGrade: 30, requiresAck: false });
  const pub = useAction<Record<string, unknown>>({ path: '/announcements', invalidate: [['announcements']], success: 'Comunicado publicado y notificado', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title="Publicar comunicado" className="max-w-2xl">
        <div className="grid gap-3">
          <Field label="Título"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Contenido"><Textarea className="min-h-40" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Prioridad"><NativeSelect value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{Object.entries(PRIO).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</NativeSelect></Field>
            <Field label="Audiencia"><NativeSelect value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}><option value="all">Todo el Staff</option><option value="department">Un departamento</option><option value="min_grade">Desde un rango</option></NativeSelect></Field>
            {f.audience === 'department' && <Field label="Departamento"><NativeSelect value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: Number(e.target.value) })}><option value={0}>…</option>{depts.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</NativeSelect></Field>}
            {f.audience === 'min_grade' && <Field label="Rango mínimo"><NativeSelect value={f.minGrade} onChange={(e) => setF({ ...f, minGrade: Number(e.target.value) })}>{[30, 50, 80, 90, 100].map((g) => <option key={g} value={g}>{GRADE_LABEL[g]}</option>)}</NativeSelect></Field>}
          </div>
          <label className="flex items-center gap-2 text-sm"><Switch checked={f.requiresAck} onCheckedChange={(c) => setF({ ...f, requiresAck: c })} /> Requiere confirmación de lectura (se mostrará de forma obligatoria)</label>
          {can('announcements.publish_direction') && <label className="flex items-center gap-2 text-sm"><Switch checked={f.isDirection} onCheckedChange={(c) => setF({ ...f, isDirection: c })} /> Comunicado de Dirección</label>}
          <Button loading={pub.isPending} disabled={f.title.trim().length < 3 || f.body.trim().length < 5 || (f.audience === 'department' && !f.departmentId)}
            onClick={() => pub.mutate({ ...f, departmentId: f.audience === 'department' ? f.departmentId : null, minGrade: f.audience === 'min_grade' ? f.minGrade : null })}>Publicar</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function AnnouncementsPage() {
  const can = useCan();
  const [open, setOpen] = useState(false);
  const q = useApi<Ann[]>(['announcements'], '/announcements');
  const read = useAction<{ id: number; acknowledge: boolean }>({ path: (b) => `/announcements/${b.id}/read`, invalidate: [['announcements']] });
  const archive = useAction<{ id: number; reason: string }>({ path: (b) => `/announcements/${b.id}/archive`, invalidate: [['announcements']], success: 'Comunicado archivado' });
  return (
    <>
      <PageHeader title="Comunicados internos" description="Noticias internas, comunicados de Dirección y por departamento, con confirmación de lectura." actions={can('announcements.publish') && <Button onClick={() => setOpen(true)}><Plus /> Publicar</Button>} />
      <QueryState query={q}>
        {(list) => list.length === 0 ? <EmptyState icon={<Megaphone />} title="No hay comunicados" /> : (
          <div className="grid gap-3">{list.map((a) => (
            <Card key={a.id} className={a.is_direction ? 'border-secondary/40' : undefined}>
              <div className="p-5" onMouseEnter={() => { if (!a.read_at) read.mutate({ id: a.id, acknowledge: false }); }}>
                <div className="flex flex-wrap items-center gap-2">
                  {a.is_direction ? <Badge variant="violet">Dirección</Badge> : null}
                  <Badge variant={PRIO[a.priority]?.variant ?? 'outline'}>{PRIO[a.priority]?.label}</Badge>
                  <Badge variant="outline">{a.audience === 'all' ? 'Todo el Staff' : a.audience === 'department' ? a.department : `Desde ${GRADE_LABEL[a.min_grade ?? 0]}`}</Badge>
                  {!a.read_at && <Badge>Nuevo</Badge>}
                  <span className="ml-auto text-xs text-muted-foreground">{a.author} · {fmtDate(a.published_at)}</span>
                </div>
                <h2 className="mt-2 text-base font-semibold">{a.title}</h2>
                <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{a.body}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {a.requires_ack ? (a.acknowledged_at ? <Badge variant="success">Lectura confirmada {fmtDate(a.acknowledged_at)}</Badge> : <Button size="sm" onClick={() => read.mutate({ id: a.id, acknowledge: true })}>Confirmar lectura</Button>) : null}
                  {a.requires_ack ? <span className="text-xs text-muted-foreground">{a.ack_count} confirmaciones</span> : null}
                  {can('announcements.publish') && <ConfirmReason title="Archivar comunicado" description="Dejará de mostrarse; el historial se conserva." trigger={<Button size="sm" variant="ghost" className="ml-auto">Archivar</Button>} onConfirm={(reason) => archive.mutateAsync({ id: a.id, reason })} />}
                </div>
              </div>
            </Card>
          ))}</div>
        )}
      </QueryState>
      {open && <Publish onClose={() => setOpen(false)} />}
    </>
  );
}
