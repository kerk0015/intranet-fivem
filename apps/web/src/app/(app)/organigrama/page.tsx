'use client';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader, QueryState, Section } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Avatar } from '@/components/ui/misc';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

interface Org { staff: { id: number; name: string; avatarUrl: string | null; grade: number; gradeLabel: string; supervisorId: number | null }[]; departments: { id: number; key: string; name: string; color: string | null }[]; members: { department_id: number; user_id: number; role: string; position_title: string | null }[] }

export default function OrgChartPage() {
  const q = useApi<Org>(['orgchart'], '/orgchart');
  const [focus, setFocus] = useState<number | null>(null);
  return (
    <>
      <PageHeader title="Organigrama" description="Estructura jerárquica desde Dirección (CEO) hasta los miembros de cada departamento. Selecciona una persona para resaltar sus departamentos." />
      <QueryState query={q}>
        {(d) => {
          const levels = [100, 90, 80, 50, 30];
          const deptOf = (uid: number) => d.members.filter((m) => m.user_id === uid).map((m) => m.department_id);
          return (
            <div className="grid gap-4">
              <Section title="Jerarquía por rango">
                <div className="grid gap-4">
                  {levels.map((g) => {
                    const people = d.staff.filter((s) => s.grade === g);
                    if (!people.length) return null;
                    return (
                      <div key={g} className="relative">
                        <p className="mb-2 text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground">{people[0]!.gradeLabel}</p>
                        <div className="flex flex-wrap justify-center gap-2">
                          {people.map((p) => (
                            <button key={p.id} type="button" onClick={() => setFocus(focus === p.id ? null : p.id)} aria-pressed={focus === p.id}
                              className={cn('flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-left text-sm transition-colors hover:border-primary/50', focus === p.id && 'border-primary ring-1 ring-primary')}>
                              <Avatar src={p.avatarUrl} name={p.name} className="size-7" />
                              <span><span className="block font-medium">{p.name}</span>{p.supervisorId && <span className="block text-[11px] text-muted-foreground">Supervisa: {d.staff.find((s) => s.id === p.supervisorId)?.name}</span>}</span>
                            </button>
                          ))}
                        </div>
                        <div className="mx-auto mt-3 h-4 w-px bg-border" />
                      </div>
                    );
                  })}
                </div>
              </Section>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {d.departments.map((dep) => {
                  const mem = d.members.filter((m) => m.department_id === dep.id);
                  const highlighted = focus !== null && deptOf(focus).includes(dep.id);
                  return (
                    <Card key={dep.id} className={cn('p-4 transition-opacity', focus !== null && !highlighted && 'opacity-40')}>
                      <p className="flex items-center gap-2 font-medium"><span className="size-2.5 rounded-full" style={{ background: dep.color ?? 'var(--primary)' }} />{dep.name}</p>
                      <ul className="mt-3 grid gap-1.5">{mem.sort((a, b) => (a.role === 'lead' ? -1 : 1) - (b.role === 'lead' ? -1 : 1)).map((m) => {
                        const p = d.staff.find((s) => s.id === m.user_id);
                        if (!p) return null;
                        return <li key={m.user_id} className="flex items-center gap-2 text-sm"><Avatar src={p.avatarUrl} name={p.name} className="size-6" /><Link href={`/staff/${p.id}`} className="hover:underline">{p.name}</Link>{m.role === 'lead' && <Badge variant="violet">Responsable</Badge>}{m.position_title && <span className="text-xs text-muted-foreground">{m.position_title}</span>}</li>;
                      })}{mem.length === 0 && <li className="text-sm text-muted-foreground">Sin miembros</li>}</ul>
                    </Card>
                  );
                })}
              </div>
            </div>
          );
        }}
      </QueryState>
    </>
  );
}
