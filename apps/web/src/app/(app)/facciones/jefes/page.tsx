'use client';
import { JOB_CATEGORY_LABELS } from '@intranet/shared';
import { Crown } from 'lucide-react';
import Link from 'next/link';
import { EmptyState, PageHeader, QueryState, SourceBadge } from '@/components/common';
import { OnlineDot } from '@/components/player-bits';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { useApi } from '@/lib/hooks';

interface BossResult {
  job: string; label: string; category: string | null; maxGrade: number; maxGradeLabel: string | null; vacant: boolean;
  bosses: { identifier: string; name: string; grade: number; slot: 'job' | 'job2'; viaOffDuty: string | null; online: boolean }[];
}

export default function FactionBossesPage() {
  const q = useApi<{ configured: boolean; liveAvailable: boolean; items: BossResult[] }>(['factions', 'bosses'], '/factions/bosses');
  return (
    <>
      <PageHeader title="Jefes de facciones" description="Jefe = jugador con el grado numérico MÁXIMO definido en job_grades para su trabajo (principal o secundario). No se usan etiquetas como «jefe» o «boss»." actions={q.data && <SourceBadge live={q.data.liveAvailable} />} />
      <QueryState query={q}>
        {(d) => !d.configured ? (
          <EmptyState icon={<Crown />} title="Ninguna organización clasificada" description="Marca qué trabajos son organizaciones en Facciones → ficha → Configuración. Los trabajos civiles quedan excluidos." />
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {d.items.map((f) => (
              <Card key={f.job} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Link href={`/facciones/${f.job}`} className="font-medium hover:underline">{f.label}</Link>
                    <p className="text-xs text-muted-foreground">Grado máximo: <span className="font-semibold text-foreground">{f.maxGrade}</span>{f.maxGradeLabel ? ` (${f.maxGradeLabel})` : ''}</p>
                  </div>
                  {f.category && <Badge variant="outline">{JOB_CATEGORY_LABELS[f.category as keyof typeof JOB_CATEGORY_LABELS]}</Badge>}
                </div>
                {f.vacant ? <p className="mt-3 rounded-lg border border-dashed border-warning/40 px-3 py-2 text-sm text-warning">Jefatura vacante</p> : (
                  <ul className="mt-3 grid gap-2">
                    {f.bosses.map((b) => (
                      <li key={b.identifier} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2">
                        <Link href={`/jugadores/${b.identifier}`} className="flex min-w-0 items-center gap-2 text-sm hover:underline"><Crown className="size-4 shrink-0 text-warning" /><span className="truncate">{b.name}</span></Link>
                        <div className="flex shrink-0 items-center gap-1">
                          {b.slot === 'job2' && <Badge variant="secondary">Trabajo secundario</Badge>}
                          {b.viaOffDuty && <Badge variant="secondary">Fuera de servicio ({b.viaOffDuty})</Badge>}
                          <OnlineDot online={d.liveAvailable ? b.online : null} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            ))}
          </div>
        )}
      </QueryState>
    </>
  );
}
