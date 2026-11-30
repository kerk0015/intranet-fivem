'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { TriangleAlert } from 'lucide-react';
import { PageHeader } from '@/components/common';
import { DataTable } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { fmtMoneyIC } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Row { account: string; label: string; money: number; duplicatedRows: number }

export default function SocietiesPage() {
  const q = useApi<Row[]>(['societies'], '/societies');
  const columns: ColumnDef<Row, unknown>[] = [
    { id: 'label', header: 'Sociedad', cell: ({ row }) => <div><p className="font-medium">{row.original.label}</p><p className="font-mono text-[11px] text-muted-foreground">{row.original.account}</p></div> },
    { id: 'money', header: 'Saldo IC', cell: ({ row }) => <span className="tabular-nums">{fmtMoneyIC(row.original.money)}</span> },
    { id: 'dup', header: 'Integridad', cell: ({ row }) => row.original.duplicatedRows ? <Badge variant="warning"><TriangleAlert /> {row.original.duplicatedRows} filas duplicadas (se muestra el máximo)</Badge> : <Badge variant="success">OK</Badge> },
  ];
  return (
    <>
      <PageHeader title="Cuentas de sociedades" description="Cuentas compartidas (addon_account_data con owner NULL). El dump contiene filas duplicadas por cuenta: se señalan sin modificarlas." />
      <DataTable columns={columns} rows={q.data} loading={q.isLoading} error={q.error} rowKey={(r) => r.account} emptyTitle="Sin cuentas de sociedad" />
    </>
  );
}
