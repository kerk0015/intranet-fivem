'use client';
import Link from 'next/link';
import { use } from 'react';
import { EmptyState, KeyValue, PageHeader, QueryState, Section } from '@/components/common';
import { InventoryGrid, StatBar, type InvItem } from '@/components/player-bits';
import { Badge } from '@/components/ui/badge';
import { fmtMoneyIC } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Inv { source: string; items: InvItem[] }
interface Detail {
  plate: string; owner: string; ownerName: string | null; type: string; job: string | null; stored: boolean; impounded: boolean; parking: string | null;
  model: { model: string; name: string; price: number; categoryLabel: string | null } | null; modelHash: string | null;
  condition: Record<string, number | null> | null; modifications: Record<string, unknown>; colors: Record<string, unknown> | null; mechanicUpgrades: Record<string, unknown> | null;
  inventories: { trunk: Inv; glovebox: Inv; legacyTrunk: Inv | null; legacyGlovebox: Inv | null };
  history: { sales: Record<string, string>[]; rentals: Record<string, string>[]; note: string | null }; imageBaseUrl: string | null;
}

export default function VehiclePage({ params }: { params: Promise<{ plate: string }> }) {
  const { plate } = use(params);
  const q = useApi<Detail>(['vehicle', plate], `/vehicles/${encodeURIComponent(decodeURIComponent(plate))}`);
  return (
    <QueryState query={q}>
      {(v) => (
        <>
          <PageHeader title={v.model?.name ?? 'Vehículo'} description={`Matrícula ${v.plate}`}>
            <div className="mt-2 flex gap-1.5">{v.stored ? <Badge variant="secondary">Guardado</Badge> : <Badge variant="outline">Fuera del garaje</Badge>}{v.impounded && <Badge variant="destructive">Incautado</Badge>}</div>
          </PageHeader>
          <div className="grid gap-4 lg:grid-cols-3">
            <Section title="Datos">
              {v.imageBaseUrl && v.model && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`${v.imageBaseUrl.replace(/\/$/, '')}/${v.model.model}.png`} alt={v.model.name} className="mb-3 max-h-36 w-full rounded-lg object-contain" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
              )}
              <KeyValue items={[
                ['Propietario', <Link key="o" className="hover:underline" href={`/jugadores/${v.owner}`}>{v.ownerName ?? v.owner}</Link>], ['Modelo', v.model ? `${v.model.name} (${v.model.model})` : `No catalogado (hash ${v.modelHash ?? '—'})`],
                ['Categoría', v.model?.categoryLabel ?? '—'], ['Precio de catálogo', v.model ? fmtMoneyIC(v.model.price) : '—'], ['Tipo', v.type], ['Facción', v.job ?? '—'], ['Garaje', v.parking ?? '—'],
              ]} />
            </Section>
            <Section title="Estado del vehículo" description="Propiedades guardadas (owned_vehicles.vehicle)">
              {v.condition ? (
                <div className="grid gap-3">
                  <StatBar label="Carrocería" value={v.condition['bodyHealth'] ?? null} max={1000} color="bg-primary" />
                  <StatBar label="Motor" value={v.condition['engineHealth'] ?? null} max={1000} color="bg-success" />
                  <StatBar label="Combustible" value={v.condition['fuelLevel'] ?? null} max={100} color="bg-warning" suffix="%" />
                </div>
              ) : <EmptyState title="Sin propiedades" />}
            </Section>
            <Section title="Modificaciones">
              {Object.keys(v.modifications).length === 0 && !v.mechanicUpgrades ? <EmptyState title="Sin modificaciones" /> : (
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(v.modifications).map(([k, val]) => <Badge key={k} variant="outline">{k.replace(/^mod/, '')}: {String(val)}</Badge>)}
                  {v.mechanicUpgrades && Object.entries(v.mechanicUpgrades).map(([k, val]) => <Badge key={k} variant="violet">{k}: {String(val)}</Badge>)}
                </div>
              )}
            </Section>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {([v.inventories.trunk, v.inventories.glovebox, v.inventories.legacyTrunk, v.inventories.legacyGlovebox].filter(Boolean) as Inv[]).map((inv, i) => (
              <Section key={inv.source} title={i === 0 ? 'Maletero' : i === 1 ? 'Guantera' : 'Inventario legacy'} description={inv.source}>
                <InventoryGrid items={inv.items.map((it) => ({ ...it, def: it.def ?? null }))} imageBaseUrl={null} />
              </Section>
            ))}
          </div>
          <Section title="Historial disponible" className="mt-4" description={v.history.note ?? undefined}>
            {v.history.sales.length + v.history.rentals.length === 0 ? <EmptyState title="Sin historial registrado" /> : (
              <ul className="divide-y divide-border text-sm">
                {v.history.sales.map((s, i) => <li key={`s${i}`} className="py-2">Venta a {s['client']} por {s['soldby']} · {s['date']}</li>)}
                {v.history.rentals.map((r, i) => <li key={`r${i}`} className="py-2">Alquiler: {r['player_name']} · {fmtMoneyIC(r['rent_price'])}</li>)}
              </ul>
            )}
          </Section>
        </>
      )}
    </QueryState>
  );
}
