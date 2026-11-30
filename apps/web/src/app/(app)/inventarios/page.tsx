'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { useState } from 'react';
import { EmptyState, PageHeader, QueryState, Section } from '@/components/common';
import { DataTable, useServerTable } from '@/components/data-table';
import { InventoryGrid, type InvItem } from '@/components/player-bits';
import { Button } from '@/components/ui/button';
import { Dialog, SheetContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { qs } from '@/lib/api';
import { fmtDate, fmtNumber } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Stash { owner: string | null; name: string; slots: number; totalCount: number; valid: boolean; lastUpdated: string | null }

function StashSheet({ stash, onClose }: { stash: Stash; onClose: () => void }) {
  const q = useApi<{ items: InvItem[]; imageBaseUrl: string | null }>(['stash', stash.name, stash.owner], `/inventories/stashes/${encodeURIComponent(stash.name)}${qs({ owner: stash.owner ?? '' })}`);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent title={`Stash «${stash.name}»`} description={`Propietario: ${stash.owner ?? 'compartido'} · ox_inventory`} className="max-w-3xl">
        <QueryState query={q}>{(d) => <InventoryGrid items={d.items} imageBaseUrl={d.imageBaseUrl} />}</QueryState>
      </SheetContent>
    </Dialog>
  );
}

export default function InventoriesPage() {
  const table = useServerTable();
  const [open, setOpen] = useState<Stash | null>(null);
  const [item, setItem] = useState('');
  const [searchItem, setSearchItem] = useState<string | null>(null);
  const { state } = table;
  const q = useApi<{ items: Stash[]; total: number; system: string }>(['stashes', state], `/inventories/stashes${qs({ page: state.page, pageSize: state.pageSize, q: state.q })}`);
  const holders = useApi<{ identifier: string; name: string; count: number }[]>(['item-holders', searchItem], searchItem ? `/inventories/item-holders?item=${encodeURIComponent(searchItem)}` : null);
  const columns: ColumnDef<Stash, unknown>[] = [
    { id: 'name', header: 'Stash', cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { id: 'owner', header: 'Propietario', cell: ({ row }) => row.original.owner ?? <span className="text-muted-foreground">Compartido</span> },
    { id: 'slots', header: 'Ranuras ocupadas', cell: ({ row }) => row.original.slots },
    { id: 'count', header: 'Unidades', cell: ({ row }) => fmtNumber(row.original.totalCount) },
    { id: 'updated', header: 'Última actualización', cell: ({ row }) => fmtDate(row.original.lastUpdated) },
  ];
  return (
    <>
      <PageHeader title="Inventarios" description="Sistema activo: ox_inventory (inventarios de jugadores en users.inventory y stashes en la tabla ox_inventory). Las tablas de inventario legacy no se combinan." />
      <div className="grid gap-4">
        <Section title="Buscar poseedores de un objeto" description="Recorre users.inventory (máx. 200 coincidencias)">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (item.trim().length >= 2) setSearchItem(item.trim()); }}>
            <Input aria-label="Nombre interno del objeto" placeholder="Nombre interno, p. ej. WEAPON_PISTOL o bandage" value={item} onChange={(e) => setItem(e.target.value)} className="max-w-sm" />
            <Button type="submit">Buscar</Button>
          </form>
          {searchItem && <div className="mt-3"><QueryState query={holders}>{(d) => d.length === 0 ? <EmptyState title="Nadie posee este objeto" /> : <ul className="divide-y divide-border text-sm">{d.map((h) => <li key={h.identifier} className="flex justify-between py-1.5"><a href={`/jugadores/${h.identifier}`} className="hover:underline">{h.name || h.identifier}</a><span className="tabular-nums">x{fmtNumber(h.count)}</span></li>)}</ul>}</QueryState></div>}
        </Section>
        <DataTable columns={columns} rows={q.data?.items} total={q.data?.total} loading={q.isLoading} error={q.error} table={table} searchPlaceholder="Nombre del stash o propietario…" rowKey={(r) => `${r.owner}:${r.name}`} onRowClick={setOpen} emptyTitle="No hay stashes registrados" />
      </div>
      {open && <StashSheet stash={open} onClose={() => setOpen(null)} />}
    </>
  );
}
