'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { EmptyState, PageHeader, QueryState, Section } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Dialog, SheetContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tooltip } from '@/components/ui/menus';
import { fmtDate, fmtMoneyIC } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Loc { x: number; y: number }
interface Housing { source: string; id: number; name: string; house: string; owner: string | null; ownerName: string | null; keyholders: number; rented: boolean; rentPrice: number | null; price: number | null; garage: boolean; bills: { pending: number; total: number } | null; location: Loc | null }
interface EsxProp { source: string; id: number; name: string; owner: string | null; ownerName: string | null; price: number; rented: boolean | null; location: Loc | null }

/** Límites aproximados del mapa de GTA V (coordenadas del juego, no ubicaciones reales). */
const MAP = { minX: -4000, maxX: 4500, minY: -4000, maxY: 8000 };

function VirtualMap({ points }: { points: { id: string; label: string; loc: Loc; owned: boolean }[] }) {
  const w = 300; const h = 420;
  const px = (x: number) => ((x - MAP.minX) / (MAP.maxX - MAP.minX)) * w;
  const py = (y: number) => h - ((y - MAP.minY) / (MAP.maxY - MAP.minY)) * h;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full max-w-sm rounded-lg border border-border bg-muted/30" role="img" aria-label="Mapa virtual de GTA V con las propiedades">
      <path d={`M${px(-3000)},${py(-3500)} L${px(3500)},${py(-3500)} L${px(4000)},${py(2000)} L${px(3500)},${py(7500)} L${px(-1000)},${py(7700)} L${px(-3500)},${py(3000)} Z`} fill="var(--muted)" opacity={0.7} />
      {points.map((p) => (
        <Tooltip key={p.id} content={p.label}>
          <circle cx={px(p.loc.x)} cy={py(p.loc.y)} r={5} fill={p.owned ? 'var(--chart-1)' : 'var(--chart-2)'} stroke="var(--card)" strokeWidth={2} tabIndex={0} aria-label={p.label} />
        </Tooltip>
      ))}
    </svg>
  );
}

function HouseSheet({ house, onClose }: { house: string; onClose: () => void }) {
  const q = useApi<{ keyholders: { identifier: string; name: string | null }[]; bills: { id: number; total: number; payed: number; date: string; breakdown: Record<string, number> }[]; rents: { identifier: string; payed: number; date: string }[]; location: Record<string, unknown> | null; stashes: { name: string }[] }>(['house', house], `/properties/house/${encodeURIComponent(house)}`);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent title={house} description="Propiedad virtual (player_houses)">
        <QueryState query={q}>
          {(d) => (
            <div className="grid gap-4 text-sm">
              <div><p className="mb-1 text-xs text-muted-foreground">Titulares de llaves</p>{d.keyholders.length ? d.keyholders.map((k) => <a key={k.identifier} href={`/jugadores/${k.identifier}`} className="mr-2 inline-block hover:underline">{k.name ?? k.identifier.slice(0, 10)}</a>) : '—'}</div>
              <div><p className="mb-1 text-xs text-muted-foreground">Inventarios asociados (ox_inventory)</p>{d.stashes.length ? d.stashes.map((s) => <Badge key={s.name} variant="outline" className="mr-1">{s.name}</Badge>) : 'Ninguno'}</div>
              <div>
                <p className="mb-1 text-xs text-muted-foreground">Facturas ({d.bills.length})</p>
                <ul className="divide-y divide-border">{d.bills.slice(0, 30).map((b) => <li key={b.id} className="flex justify-between py-1.5"><span>{fmtDate(b.date)} · {Object.entries(b.breakdown).map(([k, v]) => `${k}: ${v}`).join(', ')}</span><span className="flex items-center gap-2">{fmtMoneyIC(b.total)}{b.payed ? <Badge variant="success">Pagada</Badge> : <Badge variant="warning">Pendiente</Badge>}</span></li>)}</ul>
              </div>
              <div><p className="mb-1 text-xs text-muted-foreground">Alquileres</p>{d.rents.length ? <ul>{d.rents.map((r, i) => <li key={i}>{r.identifier.slice(0, 10)}… · {fmtMoneyIC(r.payed)} · {fmtDate(r.date)}</li>)}</ul> : 'Sin registros'}</div>
            </div>
          )}
        </QueryState>
      </SheetContent>
    </Dialog>
  );
}

function PropertiesInner() {
  const params = useSearchParams();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState<string | null>(params.get('casa'));
  useEffect(() => { const t = setTimeout(() => setDebounced(q), 300); return () => clearTimeout(t); }, [q]);
  const data = useApi<{ note: string; housing: Housing[]; esxProperties: EsxProp[] }>(['properties', debounced], `/properties${debounced ? `?q=${encodeURIComponent(debounced)}` : ''}`);
  return (
    <>
      <PageHeader title="Propiedades" description="Propiedades virtuales de GTA V (player_houses, houselocations, properties/owned_properties)." actions={<Input aria-label="Buscar" placeholder="Buscar propiedad o propietario…" className="w-64" value={q} onChange={(e) => setQ(e.target.value)} />} />
      <QueryState query={data}>
        {(d) => {
          const points = [
            ...d.housing.filter((h) => h.location).map((h) => ({ id: `h${h.id}`, label: `${h.name} · ${h.ownerName ?? 'sin propietario'}`, loc: h.location!, owned: Boolean(h.owner) })),
            ...d.esxProperties.filter((p) => p.location).map((p) => ({ id: `p${p.id}`, label: `${p.name} · ${p.ownerName ?? 'en venta'}`, loc: p.location!, owned: Boolean(p.owner) })),
          ];
          return (
            <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
              <div className="grid gap-4">
                <Section title={`Viviendas (${d.housing.length})`} description="player_houses">
                  {d.housing.length === 0 ? <EmptyState title="Sin viviendas" /> : (
                    <ul className="divide-y divide-border text-sm">{d.housing.map((h) => (
                      <li key={h.id}><button type="button" className="flex w-full flex-wrap items-center gap-2 py-2 text-left hover:bg-muted/40" onClick={() => setOpen(h.house)}>
                        <span className="min-w-0 flex-1 truncate font-medium">{h.name}</span>
                        <span className="text-xs text-muted-foreground">{h.ownerName ?? 'Sin propietario'}</span>
                        <Badge variant="outline">{h.keyholders} llaves</Badge>
                        {h.rented && <Badge variant="secondary">Alquilada {h.rentPrice ? fmtMoneyIC(h.rentPrice) : ''}</Badge>}
                        {h.garage && <Badge variant="secondary">Garaje</Badge>}
                        {h.bills && Number(h.bills.pending) > 0 && <Badge variant="warning">{h.bills.pending} facturas · {fmtMoneyIC(h.bills.total)}</Badge>}
                      </button></li>
                    ))}</ul>
                  )}
                </Section>
                <Section title={`Propiedades ESX (${d.esxProperties.length})`} description="properties + owned_properties">
                  {d.esxProperties.length === 0 ? <EmptyState title="Sin propiedades" /> : (
                    <ul className="divide-y divide-border text-sm">{d.esxProperties.map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center gap-2 py-2"><span className="flex-1">{p.name}</span><span className="text-xs text-muted-foreground">{p.ownerName ?? 'Disponible'}</span><span className="tabular-nums">{fmtMoneyIC(p.price)}</span>{p.rented && <Badge variant="secondary">Alquilada</Badge>}</li>
                    ))}</ul>
                  )}
                </Section>
              </div>
              <Section title="Mapa virtual" description={d.note}>
                {points.length ? <VirtualMap points={points} /> : <EmptyState title="Sin coordenadas registradas" />}
                <div className="mt-2 flex gap-3 text-xs text-muted-foreground"><span className="flex items-center gap-1"><span className="size-2 rounded-full bg-[var(--chart-1)]" />Con propietario</span><span className="flex items-center gap-1"><span className="size-2 rounded-full bg-[var(--chart-2)]" />Disponible</span></div>
              </Section>
            </div>
          );
        }}
      </QueryState>
      {open && <HouseSheet house={open} onClose={() => setOpen(null)} />}
    </>
  );
}

export default function PropertiesPage() {
  return <Suspense fallback={null}><PropertiesInner /></Suspense>;
}
