'use client';
import { use, useState } from 'react';
import { ConfirmReason } from '@/components/confirm';
import { EmptyState, KeyValue, Mono, PageHeader, QueryState, Section } from '@/components/common';
import { STATUS_BADGE, type SanctionRow } from '@/components/sanctions-list';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, NativeSelect, Textarea } from '@/components/ui/input';
import { fmtDate } from '@/lib/format';
import { useAction, useApi, useCan } from '@/lib/hooks';

interface Detail {
  sanction: SanctionRow; identifiers: { identifier: string }[]; resourceLogs: { action: string; staff_name: string; details: string | null; created_at: string }[];
  reviews: { id: number; kind: string; status: string; body: string; resolution: string | null; created_at: string; resolved_at: string | null; author: string; resolver: string | null }[];
  actions: { id: string; type: string; status: string; error: string | null; created_at: string }[];
}
const KIND: Record<string, string> = { note: 'Nota de revisión', appeal: 'Apelación', revocation_request: 'Solicitud de revocación', resolution: 'Resolución' };

export default function SanctionDetailPage({ params }: { params: Promise<{ source: string; sourceId: string }> }) {
  const { source, sourceId } = use(params);
  const id = decodeURIComponent(sourceId);
  const can = useCan();
  const q = useApi<Detail>(['sanction', source, id], `/sanctions/${source}/${encodeURIComponent(id)}`);
  const [kind, setKind] = useState('note');
  const [body, setBody] = useState('');
  const addReview = useAction<{ kind: string; body: string }>({ path: `/sanctions/${source}/${encodeURIComponent(id)}/reviews`, invalidate: [['sanction', source, id]], success: 'Registrado', onSuccess: () => setBody('') });
  const resolve = useAction<{ id: number; status: string; resolution: string }>({ path: (b) => `/sanctions/reviews/${b.id}/resolve`, invalidate: [['sanction', source, id]], success: (r) => (r as { note?: string })?.note ?? 'Revisión resuelta' });
  const unban = useAction<Record<string, unknown>>({ path: '/sanctions/apply', invalidate: [['sanction', source, id]], success: 'Revocación enviada al recurso de baneos (estado: pendiente)' });
  return (
    <QueryState query={q}>
      {(d) => {
        const s = d.sanction;
        const st = STATUS_BADGE[s.status] ?? { label: s.status, variant: 'secondary' as const };
        const canUnban = s.type === 'ban' && s.status === 'active' && ['bm_bans', 'fivem_bans', 'bans'].includes(s.source) && can('sanctions.revoke');
        return (
          <>
            <PageHeader title={`Expediente ${s.source}#${s.source_id}`} description={s.reason ?? ''} actions={canUnban && (
              <ConfirmReason title="Revocar baneo" description="Se ejecutará mediante el recurso de baneos autorizado en FiveM. El historial no se elimina." destructive loading={unban.isPending}
                trigger={<Button variant="destructive">Revocar baneo</Button>} onConfirm={(reason) => unban.mutateAsync({ kind: 'unban', source: s.source, banId: s.source_id, reason })} />
            )}>
              <div className="mt-2 flex gap-1.5"><Badge variant="outline">{s.type}</Badge><Badge variant={st.variant}>{st.label}</Badge></div>
            </PageHeader>
            <div className="grid gap-4 lg:grid-cols-2">
              <Section title="Datos de la sanción">
                <KeyValue items={[
                  ['Jugador', s.target_name ?? s.target_identifier], ['Staff responsable', s.staff_name], ['Fecha', fmtDate(s.created_at)], ['Duración', s.permanent ? 'Permanente' : s.duration_label ?? '—'],
                  ['Vencimiento', fmtDate(s.expires_at)], ['Revocada por', s.revoked_by ? `${s.revoked_by} · ${fmtDate(s.revoked_at)}` : '—'], ['Fuente', s.source],
                ]} />
                {d.identifiers.length > 0 && <div className="mt-3"><p className="text-xs text-muted-foreground">Identificadores baneados</p>{d.identifiers.map((i) => <div key={i.identifier}><Mono>{i.identifier}</Mono></div>)}</div>}
              </Section>
              <Section title="Registro del recurso" description="bm_ban_logs / acciones solicitadas desde la intranet">
                {d.resourceLogs.length + d.actions.length === 0 ? <EmptyState title="Sin registros" /> : (
                  <ul className="divide-y divide-border text-sm">
                    {d.resourceLogs.map((l, i) => <li key={`l${i}`} className="py-2">{l.action} · {l.staff_name} <span className="text-xs text-muted-foreground">{fmtDate(l.created_at)}</span>{l.details && <p className="text-xs">{l.details}</p>}</li>)}
                    {d.actions.map((a) => <li key={a.id} className="py-2">Intranet: {a.type} · <Badge variant="secondary">{a.status}</Badge>{a.error && <span className="text-xs text-destructive"> {a.error}</span>} <span className="text-xs text-muted-foreground">{fmtDate(a.created_at)}</span></li>)}
                  </ul>
                )}
              </Section>
              <Section title="Historial de revisión y apelaciones" className="lg:col-span-2">
                {d.reviews.length === 0 ? <p className="mb-3 text-sm text-muted-foreground">Sin revisiones.</p> : (
                  <ul className="mb-4 grid gap-2">{d.reviews.map((r) => (
                    <li key={r.id} className="rounded-lg border border-border p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2"><Badge variant="outline">{KIND[r.kind]}</Badge><Badge variant={r.status === 'open' ? 'warning' : r.status === 'accepted' ? 'success' : 'secondary'}>{r.status}</Badge><span className="text-xs text-muted-foreground">{r.author} · {fmtDate(r.created_at)}</span></div>
                      <p className="mt-1 whitespace-pre-wrap">{r.body}</p>
                      {r.resolution && <p className="mt-1 text-xs"><strong>Resolución</strong> ({r.resolver}): {r.resolution}</p>}
                      {r.status === 'open' && can('sanctions.appeals') && (
                        <div className="mt-2 flex gap-2">
                          <ConfirmReason title="Aceptar" description="La resolución quedará registrada." trigger={<Button size="sm" variant="success">Aceptar</Button>} onConfirm={(resolution) => resolve.mutateAsync({ id: r.id, status: 'accepted', resolution })} />
                          <ConfirmReason title="Rechazar" description="La resolución quedará registrada." trigger={<Button size="sm" variant="outline">Rechazar</Button>} onConfirm={(resolution) => resolve.mutateAsync({ id: r.id, status: 'rejected', resolution })} />
                        </div>
                      )}
                    </li>
                  ))}</ul>
                )}
                <div className="grid gap-2 sm:grid-cols-[200px_1fr_auto] sm:items-end">
                  <Field label="Tipo"><NativeSelect value={kind} onChange={(e) => setKind(e.target.value)}><option value="note">Nota de revisión</option><option value="appeal">Apelación</option><option value="revocation_request">Solicitud de revocación</option></NativeSelect></Field>
                  <Field label="Detalle (evidencias autorizadas: enlaces internos o descripción)"><Textarea value={body} onChange={(e) => setBody(e.target.value)} className="min-h-9" /></Field>
                  <Button loading={addReview.isPending} disabled={body.trim().length < 5} onClick={() => addReview.mutate({ kind, body })}>Registrar</Button>
                </div>
              </Section>
            </div>
          </>
        );
      }}
    </QueryState>
  );
}
