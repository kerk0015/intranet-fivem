'use client';
import { useState } from 'react';
import { ConfirmReason } from '@/components/confirm';
import { EmptyState, PageHeader, QueryState } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/input';
import { fmtDate } from '@/lib/format';
import { useAction, useApi, useCan } from '@/lib/hooks';

interface App { id: number; application_id: string; user_id: string; username: string; experience: string; reason: string; availability: string; previous_sanctions: string | null; server_changes: string | null; rules_proposed: string | null; status: string; reviewed_by: string | null; reviewed_at: string | null; created_at: string }

export default function ApplicationsPage() {
  const can = useCan();
  const [status, setStatus] = useState('pending');
  const q = useApi<{ items: App[]; total: number; writable: boolean }>(['applications', status], `/applications?pageSize=50${status ? `&status=${status}` : ''}`);
  const review = useAction<{ id: number; status: string; reason: string }>({ path: (b) => `/applications/${b.id}/review`, invalidate: [['applications']], success: (r) => (r as { note?: string }).note ?? 'Postulación resuelta' });
  return (
    <>
      <PageHeader title="Postulaciones" description="Postulaciones al Staff registradas por el bot de Discord (staff_applications)." actions={
        <NativeSelect aria-label="Estado" className="w-40" value={status} onChange={(e) => setStatus(e.target.value)}><option value="pending">Pendientes</option><option value="approved">Aprobadas</option><option value="rejected">Rechazadas</option><option value="">Todas</option></NativeSelect>
      } />
      <QueryState query={q}>
        {(d) => (
          <>
            {!d.writable && <p className="mb-3 text-xs text-muted-foreground">La escritura en la base de FiveM está deshabilitada: la resolución se realiza desde el bot de Discord (solo lectura aquí).</p>}
            {d.items.length === 0 ? <EmptyState title="No hay postulaciones" /> : (
              <div className="grid gap-3 lg:grid-cols-2">{d.items.map((a) => (
                <Card key={a.id} className="p-4 text-sm">
                  <div className="flex items-start justify-between"><div><p className="font-medium">{a.username}</p><p className="font-mono text-[11px] text-muted-foreground">Discord {a.user_id} · {fmtDate(a.created_at)}</p></div>
                    <Badge variant={a.status === 'pending' ? 'warning' : a.status === 'approved' ? 'success' : 'secondary'}>{a.status === 'pending' ? 'Pendiente' : a.status === 'approved' ? 'Aprobada' : 'Rechazada'}</Badge></div>
                  <dl className="mt-3 grid gap-2">
                    {[['Experiencia', a.experience], ['Motivación', a.reason], ['Disponibilidad', a.availability], ['Sanciones previas', a.previous_sanctions], ['Cambios propuestos', a.server_changes], ['Normas propuestas', a.rules_proposed]].filter(([, v]) => v).map(([k, v]) => (
                      <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="line-clamp-4 whitespace-pre-wrap">{v}</dd></div>
                    ))}
                  </dl>
                  {a.status === 'pending' && can('applications.review') && d.writable && (
                    <div className="mt-3 flex gap-2">
                      <ConfirmReason title="Aprobar postulación" description="Después crea su cuenta desde Gestión de Staff." trigger={<Button size="sm" variant="success">Aprobar</Button>} onConfirm={(reason) => review.mutateAsync({ id: a.id, status: 'approved', reason })} />
                      <ConfirmReason title="Rechazar postulación" description="La decisión queda auditada." trigger={<Button size="sm" variant="outline">Rechazar</Button>} onConfirm={(reason) => review.mutateAsync({ id: a.id, status: 'rejected', reason })} />
                    </div>
                  )}
                </Card>
              ))}</div>
            )}
          </>
        )}
      </QueryState>
    </>
  );
}
