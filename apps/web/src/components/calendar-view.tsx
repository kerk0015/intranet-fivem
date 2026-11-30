'use client';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { fmtDate, TZ } from '@/lib/format';
import { useAction, useApi, useCan } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { EmptyState, PageHeader, QueryState, Section } from './common';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Dialog, DialogContent, SheetContent } from './ui/dialog';
import { Field, Input, NativeSelect, Textarea } from './ui/input';

export const EVENT_TYPES: Record<string, { label: string; color: string }> = {
  meeting: { label: 'Reunión', color: 'var(--chart-1)' }, ic_event: { label: 'Evento IC', color: 'var(--chart-2)' }, training: { label: 'Capacitación', color: 'var(--chart-3)' },
  evaluation: { label: 'Evaluación', color: 'var(--chart-4)' }, absence: { label: 'Ausencia', color: 'var(--chart-5)' }, activity: { label: 'Actividad', color: 'var(--muted-foreground)' },
};

interface Ev { id: number; title: string; description: string | null; type: string; starts_at: string; ends_at: string | null; all_day: number; location: string | null; department: string | null; creator: string; my_response: string | null; has_minutes: number }
interface Cal { events: Ev[]; mafiaExpirations: { id: number; name: string; expiration_date: string }[]; leaves: { id: number; type: string; starts_on: string; ends_on: string; display_name: string }[] }
interface Item { key: string; date: string; label: string; color: string; ev?: Ev; href?: string }

const dayKey = (d: Date | string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));

function EventSheet({ id, onClose }: { id: number; onClose: () => void }) {
  const can = useCan();
  const q = useApi<Ev & { minutes: string | null; attendees: { id: number; display_name: string; response: string }[] }>(['calendar', 'event', id], `/calendar/${id}`);
  const [minutes, setMinutes] = useState<string | null>(null);
  const save = useAction<{ minutes: string }>({ method: 'PATCH', path: `/calendar/${id}`, invalidate: [['calendar']], success: 'Acta guardada' });
  const respond = useAction<{ response: string }>({ path: `/calendar/${id}/respond`, invalidate: [['calendar']], success: 'Respuesta registrada' });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent title={q.data?.title ?? 'Evento'} description={q.data ? `${EVENT_TYPES[q.data.type]?.label} · ${fmtDate(q.data.starts_at)}${q.data.ends_at ? ` → ${fmtDate(q.data.ends_at)}` : ''}` : ''}>
        <QueryState query={q}>
          {(e) => (
            <div className="grid gap-4 text-sm">
              {e.description && <p className="whitespace-pre-wrap">{e.description}</p>}
              {e.location && <p><span className="text-muted-foreground">Lugar: </span>{e.location}</p>}
              <div><p className="mb-1 text-xs text-muted-foreground">Asistentes</p>{e.attendees.length ? e.attendees.map((a) => <Badge key={a.id} variant={a.response === 'accepted' ? 'success' : a.response === 'declined' ? 'destructive' : 'secondary'} className="mr-1">{a.display_name}</Badge>) : 'Abierto'}</div>
              {e.my_response && <div className="flex gap-2"><Button size="sm" variant="success" onClick={() => respond.mutate({ response: 'accepted' })}>Asistiré</Button><Button size="sm" variant="outline" onClick={() => respond.mutate({ response: 'declined' })}>No asistiré</Button></div>}
              {e.type === 'meeting' && (
                <div className="grid gap-2">
                  <p className="text-xs text-muted-foreground">Acta de la reunión</p>
                  {can('calendar.manage') ? <>
                    <Textarea className="min-h-40" value={minutes ?? e.minutes ?? ''} onChange={(ev) => setMinutes(ev.target.value)} />
                    <Button size="sm" className="w-fit" loading={save.isPending} onClick={() => save.mutate({ minutes: minutes ?? e.minutes ?? '' })}>Guardar acta</Button>
                  </> : <p className="whitespace-pre-wrap">{e.minutes ?? 'Sin acta.'}</p>}
                </div>
              )}
            </div>
          )}
        </QueryState>
      </SheetContent>
    </Dialog>
  );
}

function CreateEvent({ defaultType, onClose }: { defaultType: string; onClose: () => void }) {
  const staff = useApi<{ items: { id: number; displayName: string; status: string }[] }>(['staff'], '/staff');
  const [f, setF] = useState({ title: '', description: '', type: defaultType, startsAt: '', endsAt: '', location: '', attendeeIds: [] as number[] });
  const create = useAction<Record<string, unknown>>({ path: '/calendar', invalidate: [['calendar']], success: 'Evento creado', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title="Nuevo evento" className="max-w-xl">
        <div className="grid gap-3">
          <Field label="Título"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Tipo"><NativeSelect value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{Object.entries(EVENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</NativeSelect></Field>
            <Field label="Inicio"><Input type="datetime-local" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} /></Field>
            <Field label="Fin"><Input type="datetime-local" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} /></Field>
          </div>
          <Field label="Lugar (in-game o canal)"><Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
          <Field label="Descripción"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <Field label="Convocados">
            <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto">{staff.data?.items.filter((s) => s.status === 'active').map((s) => (
              <button key={s.id} type="button" onClick={() => setF({ ...f, attendeeIds: f.attendeeIds.includes(s.id) ? f.attendeeIds.filter((x) => x !== s.id) : [...f.attendeeIds, s.id] })}
                className={cn('rounded-md border px-2 py-0.5 text-xs', f.attendeeIds.includes(s.id) ? 'border-primary bg-primary/15' : 'border-border')}>{s.displayName}</button>
            ))}</div>
          </Field>
          <Button loading={create.isPending} disabled={f.title.trim().length < 3 || !f.startsAt}
            onClick={() => create.mutate({ title: f.title, description: f.description || null, type: f.type, startsAt: new Date(f.startsAt).toISOString(), endsAt: f.endsAt ? new Date(f.endsAt).toISOString() : null, allDay: false, location: f.location || null, departmentId: null, attendeeIds: f.attendeeIds })}>Crear evento</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Calendario mensual con eventos propios y fuentes derivadas (vencimientos de mafias, ausencias del Staff). */
export function CalendarView({ title, description, onlyType }: { title: string; description: string; onlyType?: string }) {
  const can = useCan();
  const [cursor, setCursor] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [open, setOpen] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const from = new Date(cursor.getFullYear(), cursor.getMonth(), 1 - ((cursor.getDay() + 6) % 7));
  const to = new Date(from.getTime() + 42 * 86400_000);
  const q = useApi<Cal>(['calendar', from.toISOString(), onlyType], `/calendar?from=${from.toISOString()}&to=${to.toISOString()}${onlyType ? `&type=${onlyType}` : ''}`);
  const items = useMemo(() => {
    const out: Item[] = [];
    for (const e of q.data?.events ?? []) out.push({ key: `e${e.id}`, date: dayKey(e.starts_at), label: e.title, color: EVENT_TYPES[e.type]?.color ?? 'var(--primary)', ev: e });
    if (!onlyType) {
      for (const m of q.data?.mafiaExpirations ?? []) out.push({ key: `m${m.id}`, date: dayKey(m.expiration_date), label: `Vence ${m.name}`, color: 'var(--destructive)', href: `/mafias/mrv_mafias/${m.id}` });
      for (const l of q.data?.leaves ?? []) {
        for (let d = new Date(`${l.starts_on.slice(0, 10)}T12:00:00Z`); d <= new Date(`${l.ends_on.slice(0, 10)}T12:00:00Z`); d = new Date(d.getTime() + 86400_000)) out.push({ key: `l${l.id}${d.toISOString()}`, date: dayKey(d), label: `Ausencia: ${l.display_name}`, color: 'var(--chart-5)' });
      }
    }
    return out;
  }, [q.data, onlyType]);
  const days = Array.from({ length: 42 }, (_, i) => new Date(from.getTime() + i * 86400_000));
  const upcoming = (q.data?.events ?? []).filter((e) => new Date(e.starts_at) >= new Date()).slice(0, 8);
  return (
    <>
      <PageHeader title={title} description={description} actions={<>
        <Button variant="outline" size="icon" aria-label="Mes anterior" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}><ChevronLeft /></Button>
        <span className="min-w-36 text-center text-sm font-medium capitalize">{new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(cursor)}</span>
        <Button variant="outline" size="icon" aria-label="Mes siguiente" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}><ChevronRight /></Button>
        {can('calendar.manage') && <Button onClick={() => setCreating(true)}><Plus /> Nuevo</Button>}
      </>} />
      <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
        <QueryState query={q}>
          {() => (
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <div className="grid min-w-[700px] grid-cols-7 border-b border-border text-center text-xs text-muted-foreground">{['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => <div key={d} className="py-2">{d}</div>)}</div>
              <div className="grid min-w-[700px] grid-cols-7">
                {days.map((d) => {
                  const k = dayKey(d);
                  const its = items.filter((i) => i.date === k);
                  const today = k === dayKey(new Date());
                  return (
                    <div key={k} className={cn('min-h-24 border-b border-r border-border p-1.5', d.getMonth() !== cursor.getMonth() && 'bg-muted/20 text-muted-foreground')}>
                      <span className={cn('inline-flex size-6 items-center justify-center rounded-full text-xs', today && 'bg-primary text-primary-foreground')}>{d.getDate()}</span>
                      <ul className="mt-1 grid gap-0.5">{its.slice(0, 3).map((i) => (
                        <li key={i.key}><button type="button" onClick={() => (i.ev ? setOpen(i.ev.id) : i.href ? (window.location.href = i.href) : undefined)}
                          className="flex w-full items-center gap-1 truncate rounded px-1 py-0.5 text-left text-[11px] hover:bg-muted"><span className="size-1.5 shrink-0 rounded-full" style={{ background: i.color }} /><span className="truncate">{i.label}</span></button></li>
                      ))}{its.length > 3 && <li className="px-1 text-[10px] text-muted-foreground">+{its.length - 3} más</li>}</ul>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </QueryState>
        <Section title="Próximos">
          {upcoming.length === 0 ? <EmptyState title="Sin eventos próximos" /> : <ul className="grid gap-2">{upcoming.map((e) => (
            <li key={e.id}><button type="button" className="w-full rounded-lg border border-border p-2 text-left text-sm hover:bg-muted/40" onClick={() => setOpen(e.id)}>
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: EVENT_TYPES[e.type]?.color }} />{e.title}</span>
              <span className="text-xs text-muted-foreground">{EVENT_TYPES[e.type]?.label} · {fmtDate(e.starts_at)}</span>
            </button></li>))}</ul>}
          <div className="mt-4 flex flex-wrap gap-2 text-[11px] text-muted-foreground">{Object.values(EVENT_TYPES).map((t) => <span key={t.label} className="flex items-center gap-1"><span className="size-2 rounded-full" style={{ background: t.color }} />{t.label}</span>)}</div>
        </Section>
      </div>
      {open !== null && <EventSheet id={open} onClose={() => setOpen(null)} />}
      {creating && <CreateEvent defaultType={onlyType ?? 'activity'} onClose={() => setCreating(false)} />}
    </>
  );
}
