'use client';
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { EmptyState, ErrorState } from './common';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Skeleton } from './ui/skeleton';

export interface ServerTableState {
  page: number;
  pageSize: number;
  q: string;
  sort?: string;
  dir: 'asc' | 'desc';
}

export function useServerTable(initial: Partial<ServerTableState> = {}) {
  const [state, setState] = React.useState<ServerTableState>({ page: 1, pageSize: 25, q: '', dir: 'desc', ...initial });
  const [search, setSearch] = React.useState(state.q);
  React.useEffect(() => {
    const t = setTimeout(() => setState((s) => (s.q === search ? s : { ...s, q: search, page: 1 })), 350);
    return () => clearTimeout(t);
  }, [search]);
  return { state, setState, search, setSearch };
}

/**
 * Tabla avanzada con paginación, búsqueda y ordenamiento DEL LADO DEL SERVIDOR.
 * Para tablas pequeñas sin paginación remota se usa `rows` sin `total`.
 */
export function DataTable<T>({
  columns, rows, total, loading, error, onRetry, table, searchPlaceholder, toolbar, emptyTitle = 'Sin resultados', emptyDescription, onRowClick, rowKey, rowContextMenu,
}: {
  columns: ColumnDef<T, unknown>[];
  rows: T[] | undefined;
  total?: number;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  table?: ReturnType<typeof useServerTable>;
  searchPlaceholder?: string;
  toolbar?: React.ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  onRowClick?: (row: T) => void;
  rowKey: (row: T) => string;
  rowContextMenu?: (row: T, children: React.ReactElement) => React.ReactElement;
}) {
  const sorting: SortingState = table?.state.sort ? [{ id: table.state.sort, desc: table.state.dir === 'desc' }] : [];
  const t = useReactTable({
    data: rows ?? [],
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    manualPagination: true,
    state: { sorting },
    onSortingChange: (updater) => {
      if (!table) return;
      const next = typeof updater === 'function' ? updater(sorting) : updater;
      const s = next[0];
      table.setState((st) => ({ ...st, sort: s?.id, dir: s?.desc ? 'desc' : 'asc', page: 1 }));
    },
    getRowId: (r) => rowKey(r),
  });
  const pages = table && total !== undefined ? Math.max(1, Math.ceil(total / table.state.pageSize)) : 1;

  return (
    <div className="grid gap-3">
      {(table || toolbar) && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {table && (
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Buscar en la tabla" placeholder={searchPlaceholder ?? 'Buscar…'} value={table.search} onChange={(e) => table.setSearch(e.target.value)} className="pl-8" />
            </div>
          )}
          {toolbar && <div className="flex flex-wrap items-center gap-2">{toolbar}</div>}
        </div>
      )}
      {error ? <ErrorState error={error} {...(onRetry ? { onRetry } : {})} /> : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
              {t.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {hg.headers.map((h) => {
                    const sortable = Boolean(table) && h.column.columnDef.enableSorting === true;
                    const dir = h.column.getIsSorted();
                    return (
                      <th key={h.id} scope="col" className="px-3 py-2.5 text-left font-medium" aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                        {sortable ? (
                          <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={h.column.getToggleSortingHandler()}>
                            {flexRender(h.column.columnDef.header, h.getContext())}
                            {dir === 'asc' ? <ArrowUp className="size-3" /> : dir === 'desc' ? <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-50" />}
                          </button>
                        ) : flexRender(h.column.columnDef.header, h.getContext())}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 6 }, (_, i) => (
                  <tr key={i} className="border-b border-border last:border-0">
                    {columns.map((_, j) => <td key={j} className="px-3 py-3"><Skeleton className="h-4 w-full max-w-40" /></td>)}
                  </tr>
                ))
              ) : t.getRowModel().rows.length === 0 ? (
                <tr><td colSpan={columns.length} className="p-6"><EmptyState title={emptyTitle} {...(emptyDescription ? { description: emptyDescription } : {})} /></td></tr>
              ) : (
                t.getRowModel().rows.map((row) => {
                  const tr = (
                    <tr
                      key={row.id}
                      className={cn('border-b border-border transition-colors last:border-0 hover:bg-muted/40', onRowClick && 'cursor-pointer')}
                      onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                      onKeyDown={onRowClick ? (e) => { if (e.key === 'Enter') onRowClick(row.original); } : undefined}
                      tabIndex={onRowClick ? 0 : undefined}
                    >
                      {row.getVisibleCells().map((c) => <td key={c.id} className="px-3 py-2.5 align-middle">{flexRender(c.column.columnDef.cell, c.getContext())}</td>)}
                    </tr>
                  );
                  return rowContextMenu ? <React.Fragment key={row.id}>{rowContextMenu(row.original, tr)}</React.Fragment> : tr;
                })
              )}
            </tbody>
          </table>
        </div>
      )}
      {table && total !== undefined && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{total} registro{total === 1 ? '' : 's'} · Página {table.state.page} de {pages}</span>
          <div className="flex items-center gap-2">
            <select aria-label="Filas por página" className="h-8 rounded-md border border-input bg-card px-2" value={table.state.pageSize} onChange={(e) => table.setState((s) => ({ ...s, pageSize: Number(e.target.value), page: 1 }))}>
              {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n} / pág.</option>)}
            </select>
            <Button variant="outline" size="icon-sm" aria-label="Página anterior" disabled={table.state.page <= 1} onClick={() => table.setState((s) => ({ ...s, page: s.page - 1 }))}><ChevronLeft /></Button>
            <Button variant="outline" size="icon-sm" aria-label="Página siguiente" disabled={table.state.page >= pages} onClick={() => table.setState((s) => ({ ...s, page: s.page + 1 }))}><ChevronRight /></Button>
          </div>
        </div>
      )}
    </div>
  );
}
