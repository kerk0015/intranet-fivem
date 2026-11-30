'use client';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { EmptyState, PageHeader, QueryState } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Avatar } from '@/components/ui/misc';
import { useAction, useApi, useCan } from '@/lib/hooks';

interface Dept { id: number; key: string; name: string; description: string | null; color: string | null; active: number; members: { user_id: number; role: string; position_title: string | null; display_name: string; avatar_url: string | null; status: string }[] }

export default function DepartmentsPage() {
  const can = useCan();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ key: '', name: '', description: '', color: '#6366F1' });
  const q = useApi<Dept[]>(['departments'], '/departments');
  const create = useAction<Record<string, unknown>>({ path: '/departments', invalidate: [['departments']], success: 'Departamento creado', onSuccess: () => { setOpen(false); setForm({ key: '', name: '', description: '', color: '#6366F1' }); } });
  return (
    <>
      <PageHeader title="Departamentos internos" description="Estructura organizativa independiente del rango administrativo. Asigna responsables y miembros desde el expediente de cada miembro del Staff."
        actions={can('departments.manage') && <Button onClick={() => setOpen(true)}><Plus /> Nuevo departamento</Button>} />
      <QueryState query={q}>
        {(depts) => depts.length === 0 ? <EmptyState title="Sin departamentos" /> : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{depts.map((d) => {
            const leads = d.members.filter((m) => m.role === 'lead');
            return (
              <Card key={d.id} className="overflow-hidden">
                <div className="h-1" style={{ background: d.color ?? 'var(--primary)' }} />
                <div className="p-4">
                  <div className="flex items-start justify-between"><div><p className="font-medium">{d.name}</p>{d.description && <p className="text-xs text-muted-foreground">{d.description}</p>}</div>{!d.active && <Badge variant="secondary">Inactivo</Badge>}</div>
                  <p className="mt-3 text-xs text-muted-foreground">Responsables</p>
                  <div className="mt-1 flex flex-wrap gap-2">{leads.length ? leads.map((m) => <Link key={m.user_id} href={`/staff/${m.user_id}`} className="flex items-center gap-1.5 text-sm hover:underline"><Avatar src={m.avatar_url} name={m.display_name} className="size-6" />{m.display_name}</Link>) : <span className="text-sm text-warning">Sin responsable</span>}</div>
                  <p className="mt-3 text-xs text-muted-foreground">Miembros ({d.members.length - leads.length})</p>
                  <div className="mt-1 flex -space-x-2">{d.members.filter((m) => m.role !== 'lead').slice(0, 12).map((m) => <Link key={m.user_id} href={`/staff/${m.user_id}`} title={m.display_name}><Avatar src={m.avatar_url} name={m.display_name} className="size-7 ring-2 ring-card" /></Link>)}</div>
                </div>
              </Card>
            );
          })}</div>
        )}
      </QueryState>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Nuevo departamento">
          <div className="grid gap-3">
            <Field label="Clave (minúsculas, sin espacios)"><Input value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })} /></Field>
            <Field label="Nombre"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Descripción"><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
            <Field label="Color"><Input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} className="h-9 w-20 p-1" /></Field>
            <Button loading={create.isPending} disabled={form.key.length < 2 || form.name.trim().length < 2} onClick={() => create.mutate({ key: form.key, name: form.name, description: form.description || null, color: form.color.toUpperCase(), icon: null, parentId: null })}>Crear</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
