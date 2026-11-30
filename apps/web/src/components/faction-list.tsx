'use client';
import { JOB_CATEGORIES, JOB_CATEGORY_LABELS } from '@intranet/shared';
import { Building2, Shield, Users } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { EmptyState, PageHeader, QueryState } from './common';
import { Badge } from './ui/badge';
import { Card } from './ui/card';
import { Input, NativeSelect } from './ui/input';
import { Skeleton } from './ui/skeleton';
import { fmtMoneyIC } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export interface FactionRow {
  name: string; label: string; whitelisted: boolean; maxGrade: number | null; gradeCount: number; category: string | null; isOrganization: boolean; offDutyOf: string | null;
  suggestedOffDutyOf: string | null; logoUrl: string | null; active: boolean; configured: boolean; members: number; online: number | null; societyMoney: number | null;
}

/** Directorio dinámico de facciones/empresas: los trabajos vienen de SQL y se clasifican por configuración. */
export function FactionList({ title, description, categories, organizationsOnly }: { title: string; description: string; categories?: string[]; organizationsOnly?: boolean }) {
  const [cat, setCat] = useState(categories?.length === 1 ? categories[0]! : '');
  const [q, setQ] = useState('');
  const data = useApi<{ items: FactionRow[]; liveAvailable: boolean }>(['factions', 'list', organizationsOnly], `/factions${organizationsOnly ? '?organizationsOnly=true' : ''}`);
  return (
    <>
      <PageHeader title={title} description={description} actions={
        <>
          <Input aria-label="Buscar" placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)} className="w-48" />
          {(!categories || categories.length > 1) && (
            <NativeSelect aria-label="Categoría" className="w-52" value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">Todas las categorías</option>
              {(categories ?? [...JOB_CATEGORIES, 'unclassified']).map((c) => <option key={c} value={c}>{c === 'unclassified' ? 'Sin clasificar' : JOB_CATEGORY_LABELS[c as keyof typeof JOB_CATEGORY_LABELS]}</option>)}
            </NativeSelect>
          )}
        </>
      } />
      <QueryState query={data} skeleton={<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-36" />)}</div>}>
        {(d) => {
          const items = d.items.filter((f) => (!cat ? (!categories || (f.category !== null && categories.includes(f.category))) : cat === 'unclassified' ? !f.configured : f.category === cat))
            .filter((f) => !q || `${f.name} ${f.label}`.toLowerCase().includes(q.toLowerCase()))
            .filter((f) => !f.offDutyOf);
          const unclassified = d.items.filter((f) => !f.configured).length;
          return (
            <>
              {unclassified > 0 && !categories && <p className="mb-3 text-xs text-warning">{unclassified} trabajos sin clasificar. Clasifícalos para que la detección de jefaturas y los filtros por categoría sean precisos.</p>}
              {items.length === 0 ? <EmptyState title="No hay organizaciones en esta vista" description="Clasifica los trabajos desde la ficha de cada facción (categoría y si es organización)." /> : (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {items.map((f) => (
                    <Link key={f.name} href={`/facciones/${f.name}`} className="rounded-xl focus-visible:outline-2 focus-visible:outline-ring">
                      <Card className="h-full p-4 transition-colors hover:border-primary/50">
                        <div className="flex items-start gap-3">
                          <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {f.logoUrl ? <img src={f.logoUrl} alt="" className="size-full object-cover" /> : f.category === 'business' ? <Building2 className="size-5 text-muted-foreground" /> : <Shield className="size-5 text-muted-foreground" />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">{f.label}</p>
                            <p className="truncate font-mono text-[11px] text-muted-foreground">{f.name}</p>
                          </div>
                          {!f.active && <Badge variant="secondary">Inactiva</Badge>}
                        </div>
                        <div className="mt-3 flex flex-wrap gap-1">
                          {f.category ? <Badge variant="outline">{JOB_CATEGORY_LABELS[f.category as keyof typeof JOB_CATEGORY_LABELS]}</Badge> : <Badge variant="warning">Sin clasificar</Badge>}
                          {f.whitelisted && <Badge variant="secondary">Whitelist</Badge>}
                          {f.isOrganization && <Badge variant="violet">Organización</Badge>}
                        </div>
                        <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                          <div><p className="text-muted-foreground">Integrantes</p><p className="flex items-center gap-1 font-semibold tabular-nums"><Users className="size-3" />{f.members}</p></div>
                          <div><p className="text-muted-foreground">Conectados</p><p className="font-semibold tabular-nums">{f.online ?? '—'}</p></div>
                          <div><p className="text-muted-foreground">Rangos</p><p className="font-semibold tabular-nums">{f.gradeCount}</p></div>
                        </div>
                        {f.societyMoney !== null && <p className="mt-2 text-xs text-muted-foreground">Sociedad: <span className="text-foreground tabular-nums">{fmtMoneyIC(f.societyMoney)}</span></p>}
                      </Card>
                    </Link>
                  ))}
                </div>
              )}
            </>
          );
        }}
      </QueryState>
    </>
  );
}
