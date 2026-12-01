'use client';
import { Play, Square } from 'lucide-react';
import { useState } from 'react';
import { SimpleBarChart } from '@/components/charts';
import { ConfirmReason } from '@/components/confirm';
import { PageHeader, QueryState, Section, StatCard } from '@/components/common';
import { RangeFilter, rangeQs, type Range } from '@/components/range-filter';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect } from '@/components/ui/input';
import { fmtDate, fmtDuration } from '@/lib/format';
import { useAction, useApi, useCan } from '@/lib/hooks';

interface Mine { onDuty: boolean; seconds: { day: number; week: number; month: number }; sessions: { id: string; source: string; start: string; end: string | null }[] }
interface Report { staff: { userId: number; name: string; grade: string; seconds: number; sessions: number; sources: string[]; departments: string[] }[]; byDepartment: { name: string; seconds: number }[]; dailyIntranet: { day: string; hours: number }[] }
const SOURCE: Record<string, string> = { intranet: 'Intranet', bridge: 'FiveM (bridge)', manual: 'Manual', staff_bitacora: 'staff_bitacora', discord_bitacora: 'Bot de Discord' };

function exportCsv(rows: Report['staff']) {
  const header = 'Miembro;Rango;Horas;Sesiones;Departamentos\n';
  const body = rows.map((r) => [r.name, r.grade, (r.seconds / 3600).toFixed(2), r.sessions, r.departments.join(', ')].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
  const url = URL.createObjectURL(new Blob([`\uFEFF${header}${body}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = 'bitacoras.csv'; a.click(); URL.revokeObjectURL(url);
}

export default function LogsPage() {
  const can = useCan();
  const [range, setRange] = useState<Range>({ range: 'week' });
  const mine = useApi<Mine>(['logs', 'me'], '/logs/me', { refetchInterval: 60_000 });
  const report = useApi<Report>(['logs', 'report', range], `/logs/report${rangeQs(range)}`);
  const staff = useApi<{ items: { id: number; displayName: string }[] }>(['staff'], can('logs.manage') ? '/staff' : null);
  const [manual, setManual] = useState({ userId: 0, startedAt: '', endedAt: '' });
  const duty = useAction<{ onDuty: boolean }>({ path: '/logs/duty', invalidate: [['logs']], success: 'Bitácora actualizada' });
  const addManual = useAction<Record<string, unknown>>({ path: '/logs/manual', invalidate: [['logs']], success: 'Sesión manual registrada' });
  return (
    <>
      <PageHeader title="Bitácoras" description="Servicio del Staff unificado sin duplicados: intranet, FiveM (bridge), staff_bitacora y bot de Discord. Los solapamientos se fusionan." actions={
        <QueryState query={mine} skeleton={null}>{(m) => m.onDuty
          ? <Button variant="destructive" onClick={() => duty.mutate({ onDuty: false })} loading={duty.isPending}><Square /> Finalizar servicio</Button>
          : <Button variant="success" onClick={() => duty.mutate({ onDuty: true })} loading={duty.isPending}><Play /> Iniciar servicio</Button>}</QueryState>
      } />
      <QueryState query={mine}>
        {(m) => (
          <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
            <div className="grid grid-cols-3 gap-3 lg:grid-cols-1">
              <StatCard label="Mi total diario" value={Math.round(m.seconds.day / 36) / 100} hint={fmtDuration(m.seconds.day)} />
              <StatCard label="Mi total semanal" value={Math.round(m.seconds.week / 36) / 100} hint={fmtDuration(m.seconds.week)} />
              <StatCard label="Mi total mensual" value={Math.round(m.seconds.month / 36) / 100} hint={fmtDuration(m.seconds.month)} />
            </div>
            <Section title="Mis sesiones recientes">
              <ul className="divide-y divide-border text-sm">{m.sessions.map((s) => {
                const sec = ((s.end ? new Date(s.end) : new Date()).getTime() - new Date(s.start).getTime()) / 1000;
                return <li key={s.id} className="flex flex-wrap items-center gap-2 py-2"><Badge variant="outline">{SOURCE[s.source] ?? s.source}</Badge><span>{fmtDate(s.start)} → {s.end ? fmtDate(s.end) : <Badge variant="success">En curso</Badge>}</span><span className="ml-auto tabular-nums">{fmtDuration(sec)}</span></li>;
              })}{m.sessions.length === 0 && <li className="py-4 text-center text-muted-foreground">Sin sesiones en los últimos 30 días.</li>}</ul>
            </Section>
          </div>
        )}
      </QueryState>
      <div className="mt-6 mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Reporte del equipo</h2><RangeFilter value={range} onChange={setRange} /></div>
      <QueryState query={report}>
        {(r) => (
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Horas por miembro" actions={<Button size="sm" variant="outline" onClick={() => exportCsv(r.staff)}>Exportar CSV</Button>}>
              <ul className="divide-y divide-border text-sm">{r.staff.map((s) => <li key={s.userId} className="flex items-center gap-2 py-2"><span className="flex-1">{s.name} <span className="text-xs text-muted-foreground">· {s.grade}</span></span><span className="text-xs text-muted-foreground">{s.sessions} sesiones</span><span className="w-24 text-right tabular-nums">{fmtDuration(s.seconds)}</span></li>)}</ul>
            </Section>
            <Section title="Horas por departamento">
              <SimpleBarChart layout="horizontal-bars" data={r.byDepartment.map((d) => ({ name: d.name, horas: Math.round(d.seconds / 36) / 100 }))} x="name" series={[{ key: 'horas', label: 'Horas' }]} />
            </Section>
            {can('logs.manage') && (
              <Section title="Registrar sesión manual" description="Para correcciones; queda auditado. Máximo 24 h por sesión." className="lg:col-span-2">
                <div className="grid gap-2 sm:grid-cols-4 sm:items-end">
                  <Field label="Miembro"><NativeSelect value={manual.userId} onChange={(e) => setManual({ ...manual, userId: Number(e.target.value) })}><option value={0}>Selecciona…</option>{staff.data?.items.map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}</NativeSelect></Field>
                  <Field label="Inicio"><Input type="datetime-local" value={manual.startedAt} onChange={(e) => setManual({ ...manual, startedAt: e.target.value })} /></Field>
                  <Field label="Fin"><Input type="datetime-local" value={manual.endedAt} onChange={(e) => setManual({ ...manual, endedAt: e.target.value })} /></Field>
                  <ConfirmReason title="Registrar sesión manual" description="Quedará registrada con tu usuario como autor." trigger={<Button variant="outline" disabled={!manual.userId || !manual.startedAt || !manual.endedAt}>Registrar</Button>}
                    onConfirm={(reason) => addManual.mutateAsync({ userId: manual.userId, startedAt: new Date(manual.startedAt).toISOString(), endedAt: new Date(manual.endedAt).toISOString(), reason })} />
                </div>
              </Section>
            )}
          </div>
        )}
      </QueryState>
    </>
  );
}
