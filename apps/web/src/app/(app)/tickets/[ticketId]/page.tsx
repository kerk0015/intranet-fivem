'use client';
import { TICKET_STATUSES, TICKET_STATUS_LABELS } from '@intranet/shared';
import Link from 'next/link';
import { use, useState } from 'react';
import { ConfirmReason } from '@/components/confirm';
import { KeyValue, PageHeader, QueryState, Section } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, NativeSelect, Textarea } from '@/components/ui/input';
import { fmtDate } from '@/lib/format';
import { useAction, useApi, useCan, useMe } from '@/lib/hooks';

interface Detail {
  ticket: { ticket_id: string; user_id: string; username: string | null; category: string; status: string; claimed_by: string | null; closed_by: string | null; closed_at: string | null; closed_reason: string | null; created_at: string };
  meta: { workflow_status: string; priority: string; assigned_user_id: number | null; assigned_name: string | null; escalation_level: number; rating: number | null } | null;
  events: { id: number; kind: string; body: string | null; from_value: string | null; to_value: string | null; created_at: string; author: string }[];
  player: { identifier: string; firstname: string | null; lastname: string | null } | null; discordIntegration: { note: string };
}
const EVENT: Record<string, string> = { note: 'Nota interna', status: 'Cambio de estado', assign: 'Asignación', transfer: 'Transferencia', priority: 'Prioridad', escalate: 'Escalado', rating: 'Evaluación', reopen: 'Reapertura' };

export default function TicketPage({ params }: { params: Promise<{ ticketId: string }> }) {
  const id = decodeURIComponent(use(params).ticketId);
  const can = useCan();
  const me = useMe();
  const key = ['ticket', id];
  const q = useApi<Detail>(key, `/tickets/${encodeURIComponent(id)}`);
  const staff = useApi<{ items: { id: number; displayName: string; status: string }[] }>(['staff'], can('staff.view') ? '/staff' : null);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('');
  const [assignee, setAssignee] = useState(0);
  const base = `/tickets/${encodeURIComponent(id)}`;
  const inv = [key, ['tickets']];
  const claim = useAction({ path: `${base}/claim`, invalidate: inv, success: 'Ticket reclamado' });
  const assign = useAction<{ userId: number }>({ path: `${base}/assign`, invalidate: inv, success: 'Ticket asignado' });
  const setSt = useAction<{ status: string; reason?: string }>({ path: `${base}/status`, invalidate: inv, success: (r) => (r as { note?: string }).note ?? 'Estado actualizado' });
  const prio = useAction<{ priority: string }>({ path: `${base}/priority`, invalidate: inv, success: 'Prioridad actualizada' });
  const esc = useAction<{ reason: string }>({ path: `${base}/escalate`, invalidate: inv, success: 'Ticket escalado y superiores notificados' });
  const addNote = useAction<{ body: string }>({ path: `${base}/notes`, invalidate: inv, success: 'Nota añadida', onSuccess: () => setNote('') });
  const rate = useAction<{ rating: number }>({ path: `${base}/rating`, invalidate: inv, success: 'Evaluación registrada' });
  return (
    <QueryState query={q}>
      {(d) => {
        const st = d.meta?.workflow_status ?? (d.ticket.status === 'closed' ? 'closed' : 'open');
        const manage = can('tickets.manage');
        return (
          <>
            <PageHeader title={`Ticket ${d.ticket.ticket_id}`} description={`${d.ticket.category} · abierto por ${d.ticket.username ?? d.ticket.user_id} · ${fmtDate(d.ticket.created_at)}`}
              actions={manage && <>
                {d.meta?.assigned_user_id !== me.data?.user.id && !['closed', 'resolved'].includes(st) && <Button size="sm" onClick={() => claim.mutate(undefined)} loading={claim.isPending}>Reclamar</Button>}
                <ConfirmReason title="Escalar a superiores" description="Aumenta el nivel de escalado y notifica a rangos superiores." trigger={<Button size="sm" variant="outline">Escalar</Button>} onConfirm={(reason) => esc.mutateAsync({ reason })} />
              </>}>
              <div className="mt-2 flex flex-wrap gap-1.5"><Badge>{TICKET_STATUS_LABELS[st as keyof typeof TICKET_STATUS_LABELS] ?? st}</Badge><Badge variant="outline">Bot: {d.ticket.status}</Badge>{d.meta && d.meta.escalation_level > 0 && <Badge variant="warning">Escalado nivel {d.meta.escalation_level}</Badge>}</div>
            </PageHeader>
            <div className="grid gap-4 lg:grid-cols-3">
              <Section title="Datos" className="lg:col-span-1">
                <KeyValue items={[
                  ['Asignado a', d.meta?.assigned_name ?? '—'], ['Prioridad', d.meta?.priority ?? 'normal'], ['Reclamado en Discord por', d.ticket.claimed_by ?? '—'], ['Cerrado', d.ticket.closed_at ? `${fmtDate(d.ticket.closed_at)} · ${d.ticket.closed_reason ?? ''}` : '—'],
                  ['Jugador vinculado', d.player ? <Link key="p" className="hover:underline" href={`/jugadores/${d.player.identifier}`}>{[d.player.firstname, d.player.lastname].join(' ')}</Link> : 'Sin vínculo verificado'], ['Evaluación', d.meta?.rating ? `${d.meta.rating} / 5` : '—'],
                ]} />
                <p className="mt-3 text-xs text-muted-foreground">{d.discordIntegration.note}</p>
              </Section>
              {manage && (
                <Section title="Gestión" className="lg:col-span-2">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex items-end gap-2">
                      <Field label="Estado"><NativeSelect value={status || st} onChange={(e) => setStatus(e.target.value)}>{TICKET_STATUSES.map((s) => <option key={s} value={s}>{TICKET_STATUS_LABELS[s]}</option>)}</NativeSelect></Field>
                      {['closed', 'resolved'].includes(status) ? (
                        <ConfirmReason title="Cerrar ticket" description="Indica el motivo de cierre." trigger={<Button variant="outline">Aplicar</Button>} onConfirm={(reason) => setSt.mutateAsync({ status, reason })} />
                      ) : <Button variant="outline" disabled={!status || status === st} onClick={() => setSt.mutate({ status })}>Aplicar</Button>}
                    </div>
                    <div className="flex items-end gap-2">
                      <Field label="Prioridad"><NativeSelect value={d.meta?.priority ?? 'normal'} onChange={(e) => prio.mutate({ priority: e.target.value })}><option value="low">Baja</option><option value="normal">Normal</option><option value="high">Alta</option><option value="urgent">Urgente</option></NativeSelect></Field>
                    </div>
                    <div className="flex items-end gap-2">
                      <Field label="Asignar / transferir"><NativeSelect value={assignee} onChange={(e) => setAssignee(Number(e.target.value))}><option value={0}>Miembro…</option>{staff.data?.items.filter((s) => s.status === 'active').map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}</NativeSelect></Field>
                      <Button variant="outline" disabled={!assignee} onClick={() => assign.mutate({ userId: assignee })}>Asignar</Button>
                    </div>
                    {['closed', 'resolved'].includes(st) && d.meta?.assigned_user_id !== me.data?.user.id && (
                      <div><p className="mb-1 text-xs text-muted-foreground">Evaluar atención</p><div className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => <Button key={n} size="icon-sm" variant={d.meta?.rating === n ? 'default' : 'outline'} onClick={() => rate.mutate({ rating: n })}>{n}</Button>)}</div></div>
                    )}
                  </div>
                </Section>
              )}
              <Section title="Actividad y notas internas" className="lg:col-span-3">
                <ol className="mb-4 grid gap-3">{d.events.map((e) => (
                  <li key={e.id} className="rounded-lg border border-border p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2"><Badge variant={e.kind === 'note' ? 'default' : 'secondary'}>{EVENT[e.kind] ?? e.kind}</Badge>{(e.from_value || e.to_value) && <span className="text-xs">{e.from_value ?? '—'} → {e.to_value ?? '—'}</span>}<span className="text-xs text-muted-foreground">{e.author} · {fmtDate(e.created_at)}</span></div>
                    {e.body && <p className="mt-1 whitespace-pre-wrap">{e.body}</p>}
                  </li>
                ))}{d.events.length === 0 && <li className="text-sm text-muted-foreground">Sin actividad registrada en la intranet.</li>}</ol>
                {manage && <div className="flex gap-2"><Textarea placeholder="Nota interna (no visible para el usuario)…" value={note} onChange={(e) => setNote(e.target.value)} /><Button loading={addNote.isPending} disabled={note.trim().length < 2} onClick={() => addNote.mutate({ body: note })}>Añadir</Button></div>}
              </Section>
            </div>
          </>
        );
      }}
    </QueryState>
  );
}
