'use client';
import { Lightbulb } from 'lucide-react';
import { useState } from 'react';
import { ConfirmReason } from '@/components/confirm';
import { EmptyState, PageHeader, QueryState } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/input';
import { fmtDate } from '@/lib/format';
import { useAction, useApi, useCan } from '@/lib/hooks';

interface S { id: number; user_id: string; username: string | null; content: string; status: string; reviewed_by: string | null; reviewed_at: string | null; review_reason: string | null; created_at: string }

export default function SuggestionsPage() {
  const can = useCan();
  const [status, setStatus] = useState('pending');
  const q = useApi<{ items: S[]; total: number; writable: boolean }>(['suggestions', status], `/suggestions?pageSize=60${status ? `&status=${status}` : ''}`);
  const review = useAction<{ id: number; status: string; reason: string }>({ path: (b) => `/suggestions/${b.id}/review`, invalidate: [['suggestions']], success: 'Sugerencia resuelta' });
  return (
    <>
      <PageHeader title="Sugerencias" description="Sugerencias de la comunidad recibidas por el bot de Discord (tabla suggestions)." actions={
        <NativeSelect aria-label="Estado" className="w-40" value={status} onChange={(e) => setStatus(e.target.value)}><option value="pending">Pendientes</option><option value="approved">Aprobadas</option><option value="rejected">Rechazadas</option><option value="implemented">Implementadas</option><option value="">Todas</option></NativeSelect>
      } />
      <QueryState query={q}>
        {(d) => d.items.length === 0 ? <EmptyState icon={<Lightbulb />} title="No hay sugerencias" /> : (
          <div className="grid gap-3 md:grid-cols-2">{d.items.map((s) => (
            <Card key={s.id} className="p-4 text-sm">
              <div className="flex justify-between"><span className="font-medium">{s.username ?? s.user_id}</span><Badge variant="outline">{s.status}</Badge></div>
              <p className="mt-2 whitespace-pre-wrap">{s.content}</p>
              <p className="mt-2 text-xs text-muted-foreground">{fmtDate(s.created_at)}{s.reviewed_at ? ` · revisada ${fmtDate(s.reviewed_at)}: ${s.review_reason ?? ''}` : ''}</p>
              {s.status === 'pending' && can('suggestions.review') && d.writable && (
                <div className="mt-3 flex gap-2">
                  {(['approved', 'rejected', 'implemented'] as const).map((st) => <ConfirmReason key={st} title="Resolver sugerencia" description="La resolución quedará registrada." trigger={<Button size="sm" variant={st === 'rejected' ? 'outline' : 'success'}>{st === 'approved' ? 'Aprobar' : st === 'rejected' ? 'Rechazar' : 'Implementada'}</Button>} onConfirm={(reason) => review.mutateAsync({ id: s.id, status: st, reason })} />)}
                </div>
              )}
            </Card>
          ))}</div>
        )}
      </QueryState>
    </>
  );
}
