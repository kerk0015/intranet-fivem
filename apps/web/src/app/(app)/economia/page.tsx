'use client';
import { Banknote, Coins, Landmark, Receipt, Wallet } from 'lucide-react';
import Link from 'next/link';
import { SimpleBarChart } from '@/components/charts';
import { PageHeader, QueryState, Section, StatCard } from '@/components/common';
import { fmtDate, fmtMoneyIC } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Eco {
  totals: { players: number; cash: string | null; bank: string | null; black_money: string | null; vip_coins: string | null; invalid_accounts: number; societies: string | number; societyAccounts: number };
  pendingBills: { count: number; total: string | null };
  top: { identifier: string; firstname: string | null; lastname: string | null; bank: string; cash: string }[];
  billsBySociety: { target: string; count: number; total: string }[];
  generatedAt: string; note: string;
}

export default function EconomyPage() {
  const q = useApi<Eco>(['economy'], '/economy');
  return (
    <>
      <PageHeader title="Economía general" description="Indicadores de la economía IC (moneda virtual del juego), calculados en SQL sobre users.accounts, addon_account_data y billing." />
      <QueryState query={q}>
        {(d) => (
          <div className="grid gap-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <StatCard label="Efectivo total" value={Number(d.totals.cash ?? 0)} icon={<Banknote />} />
              <StatCard label="Saldo bancario total" value={Number(d.totals.bank ?? 0)} icon={<Landmark />} />
              <StatCard label="Dinero negro IC" value={Number(d.totals.black_money ?? 0)} icon={<Wallet />} tone="warning" />
              <StatCard label="Cuentas de sociedades" value={Number(d.totals.societies ?? 0)} icon={<Coins />} hint={`${d.totals.societyAccounts} cuentas compartidas`} href="/sociedades" />
              <StatCard label="Facturas pendientes" value={Number(d.pendingBills.count)} icon={<Receipt />} hint={fmtMoneyIC(d.pendingBills.total)} />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Section title="Mayores saldos bancarios" description="Top 10 personajes">
                <ol className="divide-y divide-border text-sm">{d.top.map((t, i) => (
                  <li key={t.identifier} className="flex items-center gap-3 py-2"><span className="w-5 text-xs text-muted-foreground">{i + 1}</span><Link className="flex-1 truncate hover:underline" href={`/jugadores/${t.identifier}`}>{[t.firstname, t.lastname].filter(Boolean).join(' ') || t.identifier}</Link><span className="tabular-nums">{fmtMoneyIC(t.bank)}</span></li>
                ))}</ol>
              </Section>
              <Section title="Facturación por sociedad" description="Importe total facturado (billing)">
                <SimpleBarChart layout="horizontal-bars" data={d.billsBySociety.map((b) => ({ target: b.target.replace(/^society_/, ''), total: Number(b.total) }))} x="target" series={[{ key: 'total', label: 'Total facturado' }]} height={300} />
              </Section>
            </div>
            <p className="text-xs text-muted-foreground">{d.note} {d.totals.invalid_accounts > 0 && `${d.totals.invalid_accounts} filas con accounts inválido excluidas.`} Calculado {fmtDate(d.generatedAt)} (caché 2 min).</p>
          </div>
        )}
      </QueryState>
    </>
  );
}
