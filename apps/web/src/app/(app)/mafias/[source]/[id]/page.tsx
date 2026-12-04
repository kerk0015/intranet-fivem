'use client';
import { Crown, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { use, useState } from 'react';
import { ConfirmReason } from '@/components/confirm';
import { EmptyState, KeyValue, PageHeader, QueryState, Section } from '@/components/common';
import { MafiaAdmin } from '@/components/mafia-admin';
import { InventoryGrid, OnlineDot, type InvItem } from '@/components/player-bits';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/input';
import { fmtDate, fmtDay } from '@/lib/format';
import { useAction, useApi, useCan } from '@/lib/hooks';

interface Member { key: string; identifier: string | null; name: string | null; rank: number | null; role: 'boss' | 'member' | 'unverified'; characterName: string | null; characterExists: boolean; online: boolean | null }
interface Detail {
  source: string; id: number; name: string; displayName: string; level: number | null; expirationDate: string | null; expired: boolean; discordRole: string | null; jefeId: string | null; strike: string | null;
  extraSlots: number | null; vehicleList: string[]; members: Member[]; bosses: Member[]; inconsistencies: { code: string; detail: string }[];
  settings: { logo_url: string | null; notes: string | null } | null; history: { uuid: string; actor_label: string; action: string; reason: string; created_at: string }[];
  vehicles: { plate: string }[]; slots: { extraSlots: number | null; note: string } | null; liveAvailable: boolean;
}

const ROLE: Record<Member['role'], { label: string; variant: 'destructive' | 'secondary' | 'warning' }> = {
  boss: { label: 'Jefe (rank 1)', variant: 'destructive' }, member: { label: 'Miembro (rank 0)', variant: 'secondary' }, unverified: { label: 'Rango a verificar', variant: 'warning' },
};

export default function MafiaDetailPage({ params }: { params: Promise<{ source: string; id: string }> }) {
  const { source, id } = use(params);
  const can = useCan();
  const q = useApi<Detail>(['mafias', source, id], `/mafias/${source}/${id}`);
  const inv = useApi<{ inventories: { source: string; label: string; items: InvItem[]; lastUpdated: string | null }[]; note: string | null }>(['mafias', source, id, 'inv'], can('mafias.view_inventory') ? `/mafias/${source}/${id}/inventory` : null);
  const [notes, setNotes] = useState<string | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const save = useAction<Record<string, unknown>>({ method: 'PUT', path: `/mafias/${source}/${id}/settings`, invalidate: [['mafias']], success: 'Configuración guardada' });
  return (
    <QueryState query={q}>
      {(m) => (
        <>
          <PageHeader title={m.displayName} description={`Sistema ${m.source} · id ${m.id}`}>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {m.expired ? <Badge variant="destructive">Vencida</Badge> : <Badge variant="success">Activa</Badge>}
              {m.strike && <Badge variant="warning">Strike: {m.strike}</Badge>}
            </div>
          </PageHeader>
          {m.inconsistencies.length > 0 && (
            <div className="mb-4 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
              <p className="mb-1 flex items-center gap-2 font-medium text-warning"><TriangleAlert className="size-4" /> Inconsistencias detectadas</p>
              <ul className="list-disc pl-6 text-xs">{m.inconsistencies.map((i) => <li key={i.detail}>{i.detail}</li>)}</ul>
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-3">
            <Section title="Datos de la organización">
              <KeyValue items={[
                ['Nivel', m.level], ['Vencimiento', fmtDay(m.expirationDate)], ['Rol de Discord', m.discordRole ?? (m.source === 'mrv_mafias' ? 'No aplica (columna inexistente)' : '—')],
                ['jefe_id', m.jefeId ?? '—'], ['Cupos extra', m.slots ? (m.extraSlots ?? 0) : 'No aplica'], ['Vehículos permitidos', m.vehicleList.join(', ') || '—'],
              ]} />
              {m.slots && <p className="mt-3 text-xs text-muted-foreground">{m.slots.note}</p>}
            </Section>
            <Section title={`Integrantes (${m.members.length})`} className="lg:col-span-2">
              {m.members.length === 0 ? <EmptyState title="Sin integrantes" /> : (
                <ul className="divide-y divide-border">{m.members.map((x) => (
                  <li key={x.key} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    {x.role === 'boss' && <Crown className="size-4 text-warning" />}
                    {x.identifier && x.characterExists ? <Link href={`/jugadores/${x.identifier}`} className="min-w-0 flex-1 truncate hover:underline">{x.characterName ?? x.name}</Link> : <span className="min-w-0 flex-1 truncate">{x.name ?? x.key}</span>}
                    <span className="text-xs text-muted-foreground">«{x.name}»</span>
                    <Badge variant={ROLE[x.role].variant}>{ROLE[x.role].label}{x.role === 'unverified' ? ` (${String(x.rank)})` : ''}</Badge>
                    {!x.identifier && <Badge variant="warning">Clave inválida: {x.key}</Badge>}
                    <OnlineDot online={x.online} />
                  </li>
                ))}</ul>
              )}
            </Section>
          </div>
          {m.source === 'mrv_mafias' && <MafiaAdmin id={id} members={m.members} vehicleList={m.vehicleList} level={m.level} />}
          {can('mafias.view_inventory') && (
            <div className="mt-4">
              <QueryState query={inv}>
                {(d) => (
                  <div className="grid gap-4">
                    {d.note && <p className="text-xs text-muted-foreground">{d.note}</p>}
                    {d.inventories.length === 0 ? <EmptyState title="Sin inventario asociado" /> : d.inventories.map((i) => (
                      <Section key={i.label} title={i.label} description={`Fuente: ${i.source}${i.lastUpdated ? ` · actualizado ${fmtDate(i.lastUpdated)}` : ''}`}>
                        <InventoryGrid items={i.items} imageBaseUrl={null} />
                      </Section>
                    ))}
                  </div>
                )}
              </QueryState>
            </div>
          )}
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Section title="Historial administrativo">
              {m.history.length === 0 ? <EmptyState title="Sin registros" /> : <ul className="divide-y divide-border text-sm">{m.history.map((h) => <li key={h.uuid} className="py-2">{h.actor_label} · {h.action} · <span className="text-muted-foreground">{h.reason}</span> <span className="text-xs text-muted-foreground">{fmtDate(h.created_at)}</span></li>)}</ul>}
            </Section>
            {can('mafias.manage') && (
              <Section title="Notas y logo (intranet)">
                <div className="grid gap-3">
                  <Field label="Logo (URL HTTPS)"><Input value={logo ?? m.settings?.logo_url ?? ''} onChange={(e) => setLogo(e.target.value)} /></Field>
                  <Field label="Notas internas"><Textarea value={notes ?? m.settings?.notes ?? ''} onChange={(e) => setNotes(e.target.value)} /></Field>
                  <ConfirmReason title="Guardar notas" description="Se registrará en el historial de la mafia." trigger={<Button className="w-fit">Guardar</Button>} loading={save.isPending}
                    onConfirm={(reason) => save.mutateAsync({ logoUrl: (logo ?? m.settings?.logo_url) || null, notes: (notes ?? m.settings?.notes) || null, reason })} />
                </div>
              </Section>
            )}
          </div>
        </>
      )}
    </QueryState>
  );
}
