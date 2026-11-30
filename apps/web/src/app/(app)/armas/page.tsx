'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { Crosshair } from 'lucide-react';
import { useState } from 'react';
import { EmptyState, Mono, PageHeader } from '@/components/common';
import { DataTable } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fmtDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Weapon { name: string; label: string | null; serial: string | null; ammo: number | null; durability: number | null; components: string[]; registered: string | null; inventoryType: string; inventory: string; ownerName: string | null; lastUpdated: string | null }

export default function WeaponsPage() {
  const [input, setInput] = useState('');
  const [q, setQ] = useState<string | null>(null);
  const data = useApi<{ items: Weapon[]; truncated: boolean; imageBaseUrl: string | null }>(['weapons', q], q ? `/weapons?q=${encodeURIComponent(q)}` : null);
  const columns: ColumnDef<Weapon, unknown>[] = [
    { id: 'name', header: 'Arma', cell: ({ row }) => <div className="flex items-center gap-2">
      {data.data?.imageBaseUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`${data.data.imageBaseUrl.replace(/\/$/, '')}/${row.original.name}.png`} alt="" className="size-8 object-contain" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
      )}
      <div><p className="font-medium">{row.original.label ?? row.original.name}</p><Mono>{row.original.name}</Mono></div></div> },
    { id: 'serial', header: 'N.º de serie virtual', cell: ({ row }) => <Mono>{row.original.serial ?? '—'}</Mono> },
    { id: 'ammo', header: 'Munición', cell: ({ row }) => row.original.ammo ?? '—' },
    { id: 'dur', header: 'Durabilidad', cell: ({ row }) => row.original.durability !== null ? `${Math.round(row.original.durability)}%` : '—' },
    { id: 'comp', header: 'Componentes', cell: ({ row }) => row.original.components.length ? row.original.components.map((c) => <Badge key={c} variant="outline">{c}</Badge>) : '—' },
    { id: 'inv', header: 'Inventario', cell: ({ row }) => <div><Badge variant="secondary">{row.original.inventoryType}</Badge> {row.original.inventoryType === 'player' ? <a className="hover:underline" href={`/jugadores/${row.original.inventory}`}>{row.original.ownerName}</a> : row.original.inventory}</div> },
    { id: 'reg', header: 'Registrada a', cell: ({ row }) => row.original.registered ?? '—' },
    { id: 'upd', header: 'Última actualización', cell: ({ row }) => fmtDate(row.original.lastUpdated) },
  ];
  return (
    <>
      <PageHeader title="Armas virtuales" description="Elementos virtuales del videojuego almacenados en ox_inventory (jugadores, stashes y dead_players). Busca por número de serie, nombre del arma o propietario." />
      <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (input.trim().length >= 2) setQ(input.trim()); }}>
        <Input aria-label="Buscar arma" placeholder="Serie (p. ej. 625016UEC…), WEAPON_SMG, nombre del propietario…" value={input} onChange={(e) => setInput(e.target.value)} className="max-w-lg" />
        <Button type="submit">Buscar</Button>
      </form>
      {!q ? <EmptyState icon={<Crosshair />} title="Introduce un criterio de búsqueda" description="Para evitar lecturas completas de los inventarios, la búsqueda requiere al menos 2 caracteres." /> : (
        <>
          <DataTable columns={columns} rows={data.data?.items} loading={data.isLoading} error={data.error} rowKey={(r) => `${r.inventoryType}:${r.inventory}:${r.serial ?? r.name}:${r.ammo}`} emptyTitle="Sin coincidencias" />
          {data.data?.truncated && <p className="mt-2 text-xs text-muted-foreground">Se muestran los primeros 500 resultados. Refina la búsqueda.</p>}
        </>
      )}
    </>
  );
}
