'use client';
import { History, Pencil } from 'lucide-react';
import { use, useState } from 'react';
import { PageHeader, QueryState, Section } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/input';
import { fmtDate, GRADE_LABEL } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

interface Doc { id: number; title: string; category: string; current_version: number; min_grade_read: number; min_grade_edit: number; content: { version: number; body: string; change_note: string; created_at: string; author: string } | null; versions: { version: number; change_note: string; created_at: string; author: string }[]; canEdit: boolean }

export default function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number(use(params).id);
  const [version, setVersion] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState('');
  const [note, setNote] = useState('');
  const q = useApi<Doc>(['document', id, version], `/documents/${id}${version ? `?version=${version}` : ''}`);
  const save = useAction<Record<string, unknown>>({ path: `/documents/${id}/versions`, invalidate: [['document', id], ['documents']], success: 'Nueva versión publicada', onSuccess: () => { setEditing(false); setVersion(null); setNote(''); } });
  return (
    <QueryState query={q}>
      {(d) => (
        <>
          <PageHeader title={d.title} description={`Versión ${d.content?.version ?? d.current_version} de ${d.current_version} · lectura desde ${GRADE_LABEL[d.min_grade_read]} · edición desde ${GRADE_LABEL[d.min_grade_edit]}`}
            actions={d.canEdit && !editing && <Button variant="outline" onClick={() => { setBody(d.content?.body ?? ''); setEditing(true); setVersion(null); }}><Pencil /> Editar</Button>} />
          <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
            <Section title={editing ? 'Editando (se creará una nueva versión)' : 'Contenido'}>
              {editing ? (
                <div className="grid gap-3">
                  <Textarea className="min-h-[50vh] font-mono text-xs" value={body} onChange={(e) => setBody(e.target.value)} />
                  <Field label="Nota del cambio"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Qué se modificó y por qué" /></Field>
                  <div className="flex gap-2"><Button variant="outline" onClick={() => setEditing(false)}>Cancelar</Button><Button loading={save.isPending} disabled={note.trim().length < 3 || !body.trim()} onClick={() => save.mutate({ body, changeNote: note, expectedVersion: d.current_version })}>Publicar versión {d.current_version + 1}</Button></div>
                </div>
              ) : <article className="whitespace-pre-wrap text-sm leading-relaxed">{d.content?.body}</article>}
            </Section>
            <Section title="Historial de versiones" actions={<History className="size-4 text-muted-foreground" />}>
              <ol className="grid gap-1">{d.versions.map((v) => (
                <li key={v.version}><button type="button" onClick={() => setVersion(v.version === d.current_version ? null : v.version)}
                  className={cn('w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted', (version ?? d.current_version) === v.version && 'bg-muted')}>
                  <span className="flex items-center gap-1.5">v{v.version}{v.version === d.current_version && <Badge variant="success">Actual</Badge>}</span>
                  <span className="block truncate text-xs text-muted-foreground">{v.change_note}</span>
                  <span className="block text-[11px] text-muted-foreground">{v.author} · {fmtDate(v.created_at)}</span>
                </button></li>
              ))}</ol>
            </Section>
          </div>
        </>
      )}
    </QueryState>
  );
}
