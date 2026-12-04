'use client';
import { REPORT_STATUS_LABELS, type ReportStatus } from '@intranet/shared';
import { ArrowLeft, CheckCircle2, Hand, MessageSquare, RotateCcw, Send, StickyNote, Users, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { KeyValue, Mono, PageHeader, QueryState, Section, SourceBadge } from '@/components/common';
import { ConfirmReason } from '@/components/confirm';
import { REPORT_VARIANT } from '@/components/op-status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, NativeSelect, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/misc';
import { fmtDate } from '@/lib/format';
import { useAction, useApi, useRealtimeInvalidate } from '@/lib/hooks';

interface Ev { id: number; type: string; actor_label: string | null; actor_name: string | null; body: string | null; data: Record<string, unknown> | null; created_at: string }
interface Detail {
  report: {
    id: number; reporter_identifier: string | null; reporter_name: string | null; character_name: string | null; reporter_server_id: number | null; category: string | null;
    message: string; status: ReportStatus; assigned_to: number | null; assigned_name: string | null; ingame_staff_name: string | null; created_at: string; taken_at: string | null; closed_at: string | null; close_reason: string | null;
  };
  online: boolean; events: Ev[]; previous: { id: number; status: ReportStatus; category: string | null; created_at: string }[]; canManage: boolean;
}

const EVENT_LABEL: Record<string, string> = {
  created: 'Reporte recibido', taken: 'Tomado', reply: 'Respuesta', transfer: 'Transferido', status: 'Cambio de estado', note: 'Nota interna',
  closed: 'Cerrado', reopened: 'Reabierto', ingame_attended: 'Atendido en el juego', ingame_deleted: 'Eliminado en el juego', delivery: 'Entrega en el juego',
};

export default function ReportDetailPage() {
  const { id } = useParams<{ id: string }>();
  const key = ['reports', 'detail', id];
  const q = useApi<Detail>(key, `/reports/${id}`);
  useRealtimeInvalidate(['report:update', 'action:update'], [key]);
  const staff = useApi<{ items: { id: number; displayName: string }[] }>(['reports', 'assignable'], q.data?.canManage ? '/reports/staff/assignable' : null);
  const inv = [key, ['reports']];
  const take = useAction({ path: `/reports/${id}/take`, invalidate: inv, success: 'Reporte tomado' });
  const reply = useAction<{ message: string }>({ path: `/reports/${id}/reply`, invalidate: inv, success: 'Respuesta enviada a FiveM: el resultado de la entrega aparecerá en el historial' });
  const note = useAction<{ body: string }>({ path: `/reports/${id}/note`, invalidate: inv, success: 'Nota guardada' });
  const transfer = useAction<{ userId: number; reason: string }>({ path: `/reports/${id}/transfer`, invalidate: inv, success: 'Reporte transferido' });
  const status = useAction<{ status: string; reason: string; notifyInGame?: boolean }, { ingameNote: string | null }>({
    path: `/reports/${id}/status`, invalidate: inv, success: (r) => (r.ingameNote ? `Actualizado en la intranet. Aviso en el juego no enviado: ${r.ingameNote}` : 'Estado actualizado'),
  });
  const [msg, setMsg] = useState('');
  const [noteText, setNoteText] = useState('');
  const [target, setTarget] = useState('');
  const [notify, setNotify] = useState(true);

  return (
    <QueryState query={q}>
      {(d) => {
        const r = d.report;
        const closed = r.status === 'resolved' || r.status === 'closed';
        return (
          <>
            <PageHeader title={`Reporte #${r.id}`} description={r.category ? `Categoría: ${r.category}` : 'Sin categoría'}
              actions={<Button variant="outline" size="sm" asChild><Link href="/reportes"><ArrowLeft /> Volver</Link></Button>} />
            <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
              <div className="grid gap-4">
                <Section title="Mensaje del jugador" actions={<Badge variant={REPORT_VARIANT[r.status]}>{REPORT_STATUS_LABELS[r.status]}</Badge>}>
                  <p className="whitespace-pre-wrap text-sm">{r.message}</p>
                </Section>
                {d.canManage && !closed && (
                  <Section title="Responder al jugador" description="Se entrega por chat dentro del juego (texto plano). Requiere que el jugador esté conectado.">
                    <Textarea value={msg} maxLength={500} onChange={(e) => setMsg(e.target.value)} placeholder="Escribe la respuesta…" aria-label="Respuesta" />
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">{msg.length}/500</span>
                      <Button size="sm" disabled={!msg.trim()} loading={reply.isPending} onClick={() => reply.mutate({ message: msg.trim() }, { onSuccess: () => setMsg('') })}><Send /> Enviar</Button>
                    </div>
                  </Section>
                )}
                <Section title="Historial">
                  <ol className="grid gap-3">
                    {d.events.map((e) => (
                      <li key={e.id} className="rounded-lg border border-border p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">{EVENT_LABEL[e.type] ?? e.type}{e.type === 'delivery' && e.data && (e.data['delivered'] ? ' ✓' : ' ✗')}</span>
                          <span>{e.actor_name ?? e.actor_label ?? 'Sistema'} · {fmtDate(e.created_at)}</span>
                        </div>
                        {e.body && <p className="mt-1 whitespace-pre-wrap text-sm">{e.body}</p>}
                        {e.type === 'transfer' && e.data?.['toName'] ? <p className="mt-1 text-xs text-muted-foreground">Para: {String(e.data['toName'])}</p> : null}
                        {e.type === 'closed' && e.data?.['ingameNote'] ? <p className="mt-1 text-xs text-warning">Aviso en el juego no enviado: {String(e.data['ingameNote'])}</p> : null}
                      </li>
                    ))}
                  </ol>
                  {d.canManage && (
                    <div className="mt-3 grid gap-2">
                      <Textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Nota interna (solo Staff)…" aria-label="Nota interna" maxLength={2000} />
                      <Button size="sm" variant="outline" className="justify-self-end" disabled={!noteText.trim()} loading={note.isPending} onClick={() => note.mutate({ body: noteText.trim() }, { onSuccess: () => setNoteText('') })}><StickyNote /> Agregar nota</Button>
                    </div>
                  )}
                </Section>
              </div>
              <div className="grid content-start gap-4">
                <Section title="Jugador" actions={<SourceBadge live={d.online} />}>
                  <KeyValue items={[
                    ['Nombre', r.reporter_name ?? '—'],
                    ['Personaje', r.character_name ?? '—'],
                    ['ID en servidor', r.reporter_server_id ?? '—'],
                    ['Identificador', r.reporter_identifier ? <Link className="underline" href={`/jugadores/${r.reporter_identifier}`}><Mono>{r.reporter_identifier.slice(0, 12)}…</Mono></Link> : '—'],
                    ['Conectado', d.online ? 'Sí' : 'No'],
                  ]} />
                </Section>
                <Section title="Gestión">
                  <KeyValue items={[
                    ['Recibido', fmtDate(r.created_at)], ['Tomado', fmtDate(r.taken_at)], ['Atiende', r.assigned_name ?? '—'],
                    ['Atendido en juego por', r.ingame_staff_name ?? '—'], ['Cerrado', fmtDate(r.closed_at)], ['Motivo de cierre', r.close_reason ?? '—'],
                  ]} />
                  {d.canManage && (
                    <div className="mt-3 grid gap-2">
                      {!closed && <Button size="sm" onClick={() => take.mutate(undefined)} loading={take.isPending}><Hand /> Tomar reporte</Button>}
                      {!closed && (
                        <ConfirmReason title="Transferir reporte" description="El reporte pasará al miembro del Staff seleccionado." confirmLabel="Transferir"
                          trigger={<Button size="sm" variant="outline" disabled={!target}><Users /> Transferir</Button>}
                          onConfirm={(reason) => transfer.mutateAsync({ userId: Number(target), reason })} loading={transfer.isPending} />
                      )}
                      {!closed && (
                        <Field label="Transferir a">
                          <NativeSelect value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Destinatario">
                            <option value="">Elegir…</option>
                            {staff.data?.items.filter((s) => s.id !== r.assigned_to).map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}
                          </NativeSelect>
                        </Field>
                      )}
                      {!closed && <label className="flex items-center gap-2 text-sm"><Switch checked={notify} onCheckedChange={setNotify} /> Avisar al jugador en el juego</label>}
                      {!closed && (
                        <ConfirmReason title="Marcar como resuelto" description="El reporte se cierra como resuelto." confirmLabel="Resolver"
                          trigger={<Button size="sm" variant="outline"><CheckCircle2 /> Resolver</Button>} loading={status.isPending}
                          onConfirm={(reason) => status.mutateAsync({ status: 'resolved', reason, notifyInGame: notify })} />
                      )}
                      {!closed && (
                        <ConfirmReason title="Cerrar reporte" description="El reporte se cierra sin resolución." confirmLabel="Cerrar" destructive
                          trigger={<Button size="sm" variant="outline"><XCircle /> Cerrar</Button>} loading={status.isPending}
                          onConfirm={(reason) => status.mutateAsync({ status: 'closed', reason, notifyInGame: notify })} />
                      )}
                      {closed && (
                        <ConfirmReason title="Reabrir reporte" description="Vuelve a quedar pendiente y sin asignar." confirmLabel="Reabrir"
                          trigger={<Button size="sm" variant="outline"><RotateCcw /> Reabrir</Button>} loading={status.isPending}
                          onConfirm={(reason) => status.mutateAsync({ status: 'pending', reason })} />
                      )}
                    </div>
                  )}
                </Section>
                {d.previous.length > 0 && (
                  <Section title="Reportes anteriores del jugador">
                    <ul className="grid gap-1 text-sm">
                      {d.previous.map((p) => (
                        <li key={p.id}><Link className="underline" href={`/reportes/${p.id}`}>#{p.id}</Link> · {REPORT_STATUS_LABELS[p.status]} · {fmtDate(p.created_at)}</li>
                      ))}
                    </ul>
                  </Section>
                )}
                <p className="flex items-center gap-1 text-xs text-muted-foreground"><MessageSquare className="size-3" /> Las respuestas y cierres quedan en la auditoría.</p>
              </div>
            </div>
          </>
        );
      }}
    </QueryState>
  );
}
