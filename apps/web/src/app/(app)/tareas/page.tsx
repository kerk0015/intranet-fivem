'use client';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, MessageSquare, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageHeader, QueryState } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, SheetContent } from '@/components/ui/dialog';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/input';
import { ProgressBar, Switch } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useAction, useApi, useCan, useMe } from '@/lib/hooks';
import { cn } from '@/lib/utils';

interface Task { id: number; title: string; description: string | null; status: string; priority: string; assignee_id: number | null; assignee: string | null; creator: string; department: string | null; due_at: string | null; progress: number; comments: number }
const COLUMNS: { key: string; label: string }[] = [{ key: 'todo', label: 'Pendientes' }, { key: 'in_progress', label: 'En progreso' }, { key: 'review', label: 'En revisión' }, { key: 'done', label: 'Completadas' }];
const PRIO: Record<string, 'secondary' | 'outline' | 'warning' | 'destructive'> = { low: 'secondary', medium: 'outline', high: 'warning', urgent: 'destructive' };
const PRIO_LABEL: Record<string, string> = { low: 'Baja', medium: 'Media', high: 'Alta', urgent: 'Urgente' };

function TaskSheet({ task, onClose }: { task: Task; onClose: () => void }) {
  const comments = useApi<{ id: number; body: string; created_at: string; author: string }[]>(['tasks', task.id, 'comments'], `/tasks/${task.id}/comments`);
  const [body, setBody] = useState('');
  const [progress, setProgress] = useState(task.progress);
  const add = useAction<{ body: string }>({ path: `/tasks/${task.id}/comments`, invalidate: [['tasks']], onSuccess: () => setBody('') });
  const upd = useAction<Record<string, unknown>>({ method: 'PATCH', path: `/tasks/${task.id}`, invalidate: [['tasks']], success: 'Tarea actualizada' });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent title={task.title} description={`${task.assignee ?? 'Sin asignar'} · creada por ${task.creator}`}>
        <div className="grid gap-4 text-sm">
          {task.description && <p className="whitespace-pre-wrap">{task.description}</p>}
          <div className="flex flex-wrap gap-2"><Badge variant={PRIO[task.priority]}>{PRIO_LABEL[task.priority]}</Badge>{task.due_at && <Badge variant="outline">Vence {fmtDate(task.due_at)}</Badge>}{task.department && <Badge variant="outline">{task.department}</Badge>}</div>
          <Field label={`Progreso: ${progress}%`}><input type="range" min={0} max={100} step={5} value={progress} onChange={(e) => setProgress(Number(e.target.value))} onMouseUp={() => upd.mutate({ progress })} onKeyUp={() => upd.mutate({ progress })} aria-label="Progreso" /></Field>
          <div>
            <p className="mb-2 text-xs text-muted-foreground">Comentarios</p>
            <QueryState query={comments}>{(list) => <ul className="grid gap-2">{list.map((c) => <li key={c.id} className="rounded-lg bg-muted/40 p-2"><p className="whitespace-pre-wrap">{c.body}</p><p className="text-xs text-muted-foreground">{c.author} · {fmtDate(c.created_at)}</p></li>)}{list.length === 0 && <li className="text-muted-foreground">Sin comentarios.</li>}</ul>}</QueryState>
            <div className="mt-2 flex gap-2"><Textarea className="min-h-9" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Escribe un comentario…" /><Button disabled={!body.trim()} loading={add.isPending} onClick={() => add.mutate({ body })}>Enviar</Button></div>
          </div>
        </div>
      </SheetContent>
    </Dialog>
  );
}

export default function TasksPage() {
  const can = useCan();
  const me = useMe();
  const qc = useQueryClient();
  const [mine, setMine] = useState(false);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<Task | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [f, setF] = useState({ title: '', description: '', priority: 'medium', assigneeId: 0, dueAt: '' });
  const q = useApi<Task[]>(['tasks', mine], `/tasks?assignee=${mine ? 'me' : 'all'}`);
  const staff = useApi<{ items: { id: number; displayName: string; status: string }[] }>(['staff'], can('tasks.manage') ? '/staff' : null);
  const create = useAction<Record<string, unknown>>({ path: '/tasks', invalidate: [['tasks']], success: 'Tarea creada', onSuccess: () => { setCreating(false); setF({ title: '', description: '', priority: 'medium', assigneeId: 0, dueAt: '' }); } });
  const move = async (task: Task, status: string) => {
    if (task.status === status) return;
    qc.setQueryData<Task[]>(['tasks', mine], (old) => old?.map((t) => (t.id === task.id ? { ...t, status } : t)));
    try { await api(`/tasks/${task.id}`, { method: 'PATCH', body: { status } }); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : 'No se pudo mover la tarea.'); }
    finally { void qc.invalidateQueries({ queryKey: ['tasks'] }); }
  };
  const canMove = (t: Task) => can('tasks.manage') || t.assignee_id === me.data?.user.id;
  return (
    <>
      <PageHeader title="Tareas" description="Tablero Kanban. Arrastra las tarjetas o usa el selector de estado (accesible con teclado)." actions={<>
        <label className="flex items-center gap-2 text-sm"><Switch checked={mine} onCheckedChange={setMine} /> Mis tareas</label>
        {can('tasks.manage') && <Button onClick={() => setCreating(true)}><Plus /> Nueva tarea</Button>}
      </>} />
      <QueryState query={q}>
        {(tasks) => (
          <div className="grid gap-3 overflow-x-auto md:grid-cols-2 xl:grid-cols-4">
            {COLUMNS.map((c) => (
              <section key={c.key} aria-label={c.label} onDragOver={(e) => e.preventDefault()} onDrop={() => { const t = tasks.find((x) => x.id === drag); if (t && canMove(t)) void move(t, c.key); setDrag(null); }}
                className="flex min-h-64 flex-col gap-2 rounded-xl border border-border bg-muted/20 p-2">
                <h2 className="flex items-center justify-between px-1 pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{c.label}<Badge variant="secondary">{tasks.filter((t) => t.status === c.key).length}</Badge></h2>
                {tasks.filter((t) => t.status === c.key).map((t) => (
                  <article key={t.id} draggable={canMove(t)} onDragStart={() => setDrag(t.id)} className={cn('rounded-lg border border-border bg-card p-3 text-sm shadow-sm', canMove(t) && 'cursor-grab active:cursor-grabbing')}>
                    <button type="button" className="text-left font-medium hover:underline" onClick={() => setOpen(t)}>{t.title}</button>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                      <Badge variant={PRIO[t.priority]}>{PRIO_LABEL[t.priority]}</Badge>
                      {t.due_at && <span className={cn('flex items-center gap-1', new Date(t.due_at) < new Date() && t.status !== 'done' ? 'text-destructive' : 'text-muted-foreground')}><CalendarClock className="size-3" />{fmtDate(t.due_at, { dateStyle: 'short' })}</span>}
                      {t.comments > 0 && <span className="flex items-center gap-1 text-muted-foreground"><MessageSquare className="size-3" />{t.comments}</span>}
                    </div>
                    {t.progress > 0 && t.status !== 'done' && <ProgressBar value={t.progress} label="Progreso" className="mt-2 h-1" />}
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-muted-foreground">{t.assignee ?? 'Sin asignar'}</span>
                      {canMove(t) && <select aria-label={`Estado de ${t.title}`} className="rounded border border-border bg-card px-1 text-xs" value={t.status} onChange={(e) => void move(t, e.target.value)}>{COLUMNS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select>}
                    </div>
                  </article>
                ))}
              </section>
            ))}
          </div>
        )}
      </QueryState>
      {open && <TaskSheet task={open} onClose={() => setOpen(null)} />}
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent title="Nueva tarea">
          <div className="grid gap-3">
            <Field label="Título"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <Field label="Descripción"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Prioridad"><NativeSelect value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{Object.entries(PRIO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect></Field>
              <Field label="Responsable"><NativeSelect value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: Number(e.target.value) })}><option value={0}>Sin asignar</option>{staff.data?.items.filter((s) => s.status === 'active').map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}</NativeSelect></Field>
              <Field label="Fecha límite"><Input type="datetime-local" value={f.dueAt} onChange={(e) => setF({ ...f, dueAt: e.target.value })} /></Field>
            </div>
            <Button loading={create.isPending} disabled={f.title.trim().length < 3} onClick={() => create.mutate({ title: f.title, description: f.description || null, priority: f.priority, assigneeId: f.assigneeId || null, departmentId: null, dueAt: f.dueAt ? new Date(f.dueAt).toISOString() : null })}>Crear</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
