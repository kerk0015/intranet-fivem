'use client';
import { Crown, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { EmptyState, PageHeader, QueryState } from '@/components/common';
import { OnlineDot } from '@/components/player-bits';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { fmtDay } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Item { source: string; id: number; name: string; level: number | null; expirationDate: string | null; status: string; jefeId: string | null; bosses: { identifier: string | null; memberName: string | null; characterName: string | null; online: boolean | null; rank: number | null }[]; inconsistencies: { code: string; detail: string }[] }

export default function MafiaBossesPage() {
  const q = useApi<{ liveAvailable: boolean; items: Item[] }>(['mafias', 'bosses'], '/mafias/bosses');
  return (
    <>
      <PageHeader title="Jefes de mafias" description="Jefe = integrante con rank = 1 en los miembros JSON de la mafia. No se usa el nivel (level) de la organización ni MAX(rank); jefe_id solo se usa para detectar inconsistencias." />
      <QueryState query={q}>
        {(d) => d.items.length === 0 ? <EmptyState title="No hay mafias registradas" /> : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {d.items.map((m) => (
              <Card key={`${m.source}${m.id}`} className="p-4">
                <div className="flex items-start justify-between">
                  <div>
                    <Link href={`/mafias/${m.source}/${m.id}`} className="font-medium hover:underline">{m.name}</Link>
                    <p className="text-xs text-muted-foreground">Nivel {m.level ?? '—'} · vence {fmtDay(m.expirationDate)}</p>
                  </div>
                  <Badge variant="outline">{m.source}</Badge>
                </div>
                {m.bosses.length === 0 ? <p className="mt-3 rounded-lg border border-dashed border-warning/40 px-3 py-2 text-sm text-warning">Sin jefe registrado</p> : (
                  <ul className="mt-3 grid gap-2">{m.bosses.map((b, i) => (
                    <li key={i} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 text-sm">
                      <span className="flex min-w-0 items-center gap-2"><Crown className="size-4 shrink-0 text-warning" />
                        {b.identifier ? <Link className="truncate hover:underline" href={`/jugadores/${b.identifier}`}>{b.characterName ?? b.memberName ?? b.identifier}</Link> : <span className="truncate">{b.memberName}</span>}
                      </span>
                      <OnlineDot online={b.online} />
                    </li>
                  ))}</ul>
                )}
                {m.inconsistencies.map((i) => <p key={i.detail} className="mt-2 flex items-start gap-1.5 text-xs text-warning"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" />{i.detail}</p>)}
              </Card>
            ))}
          </div>
        )}
      </QueryState>
    </>
  );
}
