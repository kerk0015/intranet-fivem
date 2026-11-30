'use client';
import { useState } from 'react';
import { fmtDate, fmtMoneyIC } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { SimpleBarChart } from './charts';
import { QueryState, Section, StatCard } from './common';
import { RangeFilter, rangeQs, type Range } from './range-filter';

interface Exec {
  from: string; to: string; actionsByModule: { module: string; count: number }[]; staffChanges: { action: string; count: number }[];
  sanctionsRequested: { requested: number } | null; tickets: { opened: number; closed: number } | null; economyIc: { cash: string | null; bank: string | null; black_money: string | null } | null;
  approvalsPending: { c: number } | null; players: { peak: number | null; avg: number | null } | null;
  mafias: { total: number; expired: number; withoutBoss: number; inconsistencies: number };
}
const STAFF_ACTION: Record<string, string> = { onboard: 'Incorporaciones', promote: 'Ascensos', demote: 'Descensos', dismiss: 'Destituciones', suspend: 'Suspensiones', warn: 'Advertencias', department: 'Cambios de departamento', permissions: 'Cambios de permisos', reset_access: 'Accesos restablecidos', supervisor: 'Supervisores', unsuspend: 'Reactivaciones' };

/** Informe ejecutivo: indicadores agregados del periodo (datos reales; sin cifras ficticias). */
export function ExecutiveReport() {
  const [range, setRange] = useState<Range>({ range: 'month' });
  const q = useApi<Exec>(['executive', range], `/executive${rangeQs(range)}`);
  return (
    <div className="grid gap-4">
      <div className="flex justify-end"><RangeFilter value={range} onChange={setRange} /></div>
      <QueryState query={q}>
        {(d) => (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
              <StatCard label="Pico de jugadores" value={d.players?.peak ?? null} hint={d.players?.avg ? `Promedio ${d.players.avg}` : undefined} unavailable="Sin muestras del bridge" />
              <StatCard label="Tickets abiertos" value={Number(d.tickets?.opened ?? 0)} hint={`${d.tickets?.closed ?? 0} cerrados`} />
              <StatCard label="Sanciones solicitadas" value={Number(d.sanctionsRequested?.requested ?? 0)} hint="desde la intranet" />
              <StatCard label="Aprobaciones pendientes" value={Number(d.approvalsPending?.c ?? 0)} tone={Number(d.approvalsPending?.c) ? 'warning' : 'default'} />
              <StatCard label="Mafias sin jefe" value={d.mafias.withoutBoss} tone={d.mafias.withoutBoss ? 'warning' : 'default'} hint={`${d.mafias.total} mafias · ${d.mafias.expired} vencidas`} />
              <StatCard label="Inconsistencias en mafias" value={d.mafias.inconsistencies} tone={d.mafias.inconsistencies ? 'warning' : 'default'} />
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              <Section title="Economía IC (actual)">
                <ul className="grid gap-2 text-sm">
                  <li className="flex justify-between"><span className="text-muted-foreground">Efectivo</span><span className="tabular-nums">{fmtMoneyIC(d.economyIc?.cash)}</span></li>
                  <li className="flex justify-between"><span className="text-muted-foreground">Bancos</span><span className="tabular-nums">{fmtMoneyIC(d.economyIc?.bank)}</span></li>
                  <li className="flex justify-between"><span className="text-muted-foreground">Dinero negro</span><span className="tabular-nums">{fmtMoneyIC(d.economyIc?.black_money)}</span></li>
                </ul>
              </Section>
              <Section title="Actividad administrativa por módulo"><SimpleBarChart layout="horizontal-bars" data={d.actionsByModule.map((a) => ({ module: a.module, count: Number(a.count) }))} x="module" series={[{ key: 'count', label: 'Acciones' }]} height={220} /></Section>
              <Section title="Movimientos del Staff">
                {d.staffChanges.length === 0 ? <p className="text-sm text-muted-foreground">Sin movimientos en el periodo.</p> : <ul className="grid gap-1.5 text-sm">{d.staffChanges.map((s) => <li key={s.action} className="flex justify-between"><span>{STAFF_ACTION[s.action] ?? s.action}</span><span className="tabular-nums">{s.count}</span></li>)}</ul>}
              </Section>
            </div>
            <p className="text-xs text-muted-foreground">Periodo: {fmtDate(d.from)} → {fmtDate(d.to)}</p>
          </>
        )}
      </QueryState>
    </div>
  );
}
