'use client';
import Link from 'next/link';
import { use, useState } from 'react';
import { ConfirmReason } from '@/components/confirm';
import { PageHeader, QueryState, Section } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect, Textarea } from '@/components/ui/input';
import { fmtDate } from '@/lib/format';
import { useAction, useApi, useCan } from '@/lib/hooks';

interface Case { id: number; title: string; summary: string; status: string; confidential: number; subject_identifier: string | null; created_at: string; entries: { id: number; body: string; created_at: string; author: string }[] }
const STATUS: Record<string, string> = { open: 'Abierto', investigating: 'En investigación', resolved: 'Resuelto', archived: 'Archivado' };

export default function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number(use(params).id);
  const can = useCan();
  const [body, setBody] = useState('');
  const [status, setStatus] = useState('');
  const q = useApi<Case>(['case', id], `/cases/${id}`);
  const add = useAction<{ body: string }>({ path: `/cases/${id}/entries`, invalidate: [['case', id]], success: 'Entrada añadida', onSuccess: () => setBody('') });
  const setSt = useAction<{ status: string; reason: string }>({ method: 'PATCH', path: `/cases/${id}`, invalidate: [['case', id], ['cases']], success: 'Estado actualizado' });
  return (
    <QueryState query={q}>
      {(c) => (
        <>
          <PageHeader title={`#${c.id} · ${c.title}`} description={`Creado ${fmtDate(c.created_at)}`} actions={can('cases.manage') && (
            <div className="flex items-center gap-2">
              <NativeSelect aria-label="Estado" className="w-44" value={status || c.status} onChange={(e) => setStatus(e.target.value)}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect>
              <ConfirmReason title="Cambiar estado" description="Quedará registrado en auditoría." trigger={<Button variant="outline" disabled={!status || status === c.status}>Aplicar</Button>} onConfirm={(reason) => setSt.mutateAsync({ status, reason })} />
            </div>
          )}>
            <div className="mt-2 flex gap-1.5"><Badge variant="warning">{STATUS[c.status]}</Badge>{c.confidential ? <Badge variant="violet">Confidencial</Badge> : null}{c.subject_identifier && <Link href={`/jugadores/${c.subject_identifier}`}><Badge variant="outline">Jugador vinculado</Badge></Link>}</div>
          </PageHeader>
          <div className="grid gap-4">
            <Section title="Resumen"><p className="whitespace-pre-wrap text-sm">{c.summary}</p></Section>
            <Section title="Diario del expediente">
              <ol className="mb-4 grid gap-2">{c.entries.map((e) => <li key={e.id} className="rounded-lg border border-border p-3 text-sm"><p className="whitespace-pre-wrap">{e.body}</p><p className="mt-1 text-xs text-muted-foreground">{e.author} · {fmtDate(e.created_at)}</p></li>)}
                {c.entries.length === 0 && <li className="text-sm text-muted-foreground">Sin entradas.</li>}</ol>
              <div className="flex gap-2"><Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Nueva entrada (hallazgos, entrevistas, conclusiones)…" /><Button loading={add.isPending} disabled={body.trim().length < 2} onClick={() => add.mutate({ body })}>Añadir</Button></div>
            </Section>
          </div>
        </>
      )}
    </QueryState>
  );
}
