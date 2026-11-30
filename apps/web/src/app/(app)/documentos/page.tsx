'use client';
import { FileText, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { EmptyState, PageHeader, QueryState } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/input';
import { fmtDate, GRADE_LABEL } from '@/lib/format';
import { useAction, useApi, useCan, useMe } from '@/lib/hooks';

const DOC_CATEGORIES: Record<string, string> = { manual: 'Manual del Staff', regulation: 'Normativas y reglamentos', protocol: 'Protocolos', procedure: 'Procedimientos internos', department: 'Documentos de departamento', other: 'Otros' };
interface Doc { id: number; title: string; category: string; current_version: number; min_grade_read: number; min_grade_edit: number; updated_at: string; department: string | null; author: string }

function DocsInner() {
  const params = useSearchParams();
  const router = useRouter();
  const can = useCan();
  const me = useMe();
  const cat = params.get('categoria') ?? '';
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: '', category: cat || 'manual', minGradeRead: 30, minGradeEdit: 80, body: '' });
  const q = useApi<Doc[]>(['documents', cat, search], `/documents?${cat ? `categoria=${cat}&` : ''}${search ? `q=${encodeURIComponent(search)}` : ''}`);
  const create = useAction<Record<string, unknown>, { id: number }>({ path: '/documents', invalidate: [['documents']], success: 'Documento creado', onSuccess: (r) => router.push(`/documentos/${r.id}`) });
  const myGrade = me.data?.user.grade ?? 0;
  return (
    <>
      <PageHeader title={cat ? DOC_CATEGORIES[cat] ?? 'Documentación' : 'Documentación interna'} description="Manual, reglamentos, protocolos y procedimientos con historial de versiones y permisos de lectura/edición por rango."
        actions={<>
          <Input aria-label="Buscar" placeholder="Buscar por título…" className="w-56" value={search} onChange={(e) => setSearch(e.target.value)} />
          <NativeSelect aria-label="Categoría" className="w-52" value={cat} onChange={(e) => router.push(e.target.value ? `/documentos?categoria=${e.target.value}` : '/documentos')}><option value="">Todas</option>{Object.entries(DOC_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect>
          {can('documents.manage') && <Button onClick={() => setOpen(true)}><Plus /> Nuevo</Button>}
        </>} />
      <QueryState query={q}>
        {(docs) => docs.length === 0 ? <EmptyState icon={<FileText />} title="No hay documentos" /> : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{docs.map((d) => (
            <Link key={d.id} href={`/documentos/${d.id}`} className="rounded-xl focus-visible:outline-2 focus-visible:outline-ring">
              <Card className="h-full p-4 transition-colors hover:border-primary/50">
                <div className="flex items-start gap-3"><FileText className="mt-0.5 size-5 shrink-0 text-primary" /><div className="min-w-0"><p className="font-medium">{d.title}</p><p className="text-xs text-muted-foreground">{DOC_CATEGORIES[d.category]}{d.department ? ` · ${d.department}` : ''}</p></div></div>
                <div className="mt-3 flex flex-wrap gap-1.5 text-xs"><Badge variant="outline">v{d.current_version}</Badge><Badge variant="secondary">Lectura: {GRADE_LABEL[d.min_grade_read]}</Badge><span className="ml-auto text-muted-foreground">{fmtDate(d.updated_at, { dateStyle: 'short' })}</span></div>
              </Card>
            </Link>
          ))}</div>
        )}
      </QueryState>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Nuevo documento" className="max-w-2xl">
          <div className="grid gap-3">
            <Field label="Título"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Categoría"><NativeSelect value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{Object.entries(DOC_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect></Field>
              <Field label="Lectura desde"><NativeSelect value={f.minGradeRead} onChange={(e) => setF({ ...f, minGradeRead: Number(e.target.value) })}>{[30, 50, 80, 90, 100].filter((g) => g <= myGrade).map((g) => <option key={g} value={g}>{GRADE_LABEL[g]}</option>)}</NativeSelect></Field>
              <Field label="Edición desde"><NativeSelect value={f.minGradeEdit} onChange={(e) => setF({ ...f, minGradeEdit: Number(e.target.value) })}>{[30, 50, 80, 90, 100].filter((g) => g <= myGrade).map((g) => <option key={g} value={g}>{GRADE_LABEL[g]}</option>)}</NativeSelect></Field>
            </div>
            <Field label="Contenido"><Textarea className="min-h-60 font-mono text-xs" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
            <Button loading={create.isPending} disabled={f.title.trim().length < 3 || !f.body.trim()} onClick={() => create.mutate({ ...f, departmentId: null })}>Crear documento</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function DocumentsPage() {
  return <Suspense fallback={null}><DocsInner /></Suspense>;
}
