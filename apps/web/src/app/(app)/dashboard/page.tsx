'use client';
import {
  Ban, Building2, Car, Clock, Database, Gavel, House, Server, Shield, ShieldCheck, Skull, Ticket, UserCheck, UserPlus, Users, Wifi,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { SimpleBarChart, TimeAreaChart, pivot } from '@/components/charts';
import { PageHeader, QueryState, Section, StatCard } from '@/components/common';
import { RangeFilter, rangeQs, type Range } from '@/components/range-filter';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { fmtDate, fmtDuration, fmtRelative } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Summary {
  players: { registered: number; online: number | null; maxPlayers: number | null; connections24h: number | null; new7d: number | null; newPlayersNote: string };
  staff: { total: number; online: number | null; onDuty: number };
  tickets: { pending: number };
  sanctions: { active: number; activeBans: number };
  organizations: { factions: number; businesses: number; mafias: number; unclassifiedJobs: boolean };
  assets: { vehicles: number; properties: number };
}
interface Status { fivemDb: { ok: boolean; latencyMs: number | null }; intranetDb: { ok: boolean; latencyMs: number | null }; redis: { ok: boolean; kind: string }; fivem: { online: boolean; uptimeSeconds: number | null; lastHeartbeatAt: string | null; bridgeConnected: boolean }; apiUptimeSeconds: number }
interface Charts { bucket: 'hour' | 'day'; playersSeries: { t: string; avg: number; max: number }[]; byHour: { hour: number; avg: number }[]; growth: { day: string; count: number }[]; sanctions: { day: string; type: string; count: number }[]; team: { name: string; hours: number }[] }
interface ActivityRow { uuid: string; actor_label: string | null; action: string; module: string; status: string; created_at: string }

const BRIDGE_HINT = 'Requiere el bridge de FiveM conectado';

function ServiceRow({ label, ok, detail, icon }: { label: string; ok: boolean; detail: string; icon: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 py-2">
      <span className="text-muted-foreground [&_svg]:size-4">{icon}</span>
      <span className="flex-1 text-sm">{label}</span>
      <span className="text-xs text-muted-foreground">{detail}</span>
      <Badge variant={ok ? 'success' : 'destructive'}>{ok ? 'Operativo' : 'Caído'}</Badge>
    </li>
  );
}

export default function DashboardPage() {
  const [range, setRange] = useState<Range>({ range: 'week' });
  const summary = useApi<Summary>(['dashboard', 'summary'], '/dashboard/summary', { refetchInterval: 30_000 });
  const status = useApi<Status>(['status'], '/status', { refetchInterval: 30_000 });
  const charts = useApi<Charts>(['dashboard', 'charts', range], `/dashboard/charts${rangeQs(range)}`);
  const activity = useApi<ActivityRow[]>(['dashboard', 'activity'], '/dashboard/activity', { refetchInterval: 20_000 });
  const tFmt = (v: string) => charts.data?.bucket === 'hour' ? fmtDate(v, { hour: '2-digit', minute: '2-digit' }) : fmtDate(v, { day: '2-digit', month: '2-digit' });

  return (
    <>
      <PageHeader title="Dashboard" description="Visión general del servidor con datos reales de SQL y de FiveM en tiempo real." actions={<RangeFilter value={range} onChange={setRange} />} />
      <QueryState query={summary} skeleton={<div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>}>
        {(s) => (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
            <StatCard label="Jugadores registrados" value={s.players.registered} icon={<Users />} href="/jugadores" />
            <StatCard label="Conectados ahora" value={s.players.online} icon={<Wifi />} tone="success" hint={s.players.maxPlayers ? `Capacidad máxima: ${s.players.maxPlayers}` : undefined} unavailable={BRIDGE_HINT} href="/jugadores/conectados" />
            <StatCard label="Conexiones 24 h" value={s.players.connections24h} icon={<Clock />} hint="Jugadores únicos" unavailable="Aún no hay conexiones registradas por el bridge" />
            <StatCard label="Jugadores nuevos (7 días)" value={s.players.new7d} icon={<UserPlus />} unavailable={s.players.newPlayersNote} />
            <StatCard label="Staff total" value={s.staff.total} icon={<ShieldCheck />} href="/staff" />
            <StatCard label="Staff en servicio" value={s.staff.onDuty} icon={<UserCheck />} hint={s.staff.online !== null ? `${s.staff.online} conectados en el juego` : 'Conectados en el juego: no disponible'} href="/bitacoras" />
            <StatCard label="Tickets pendientes" value={s.tickets.pending} icon={<Ticket />} tone={s.tickets.pending ? 'warning' : 'default'} href="/tickets" />
            <StatCard label="Sanciones activas" value={s.sanctions.active} icon={<Gavel />} href="/sanciones" />
            <StatCard label="Baneos activos" value={s.sanctions.activeBans} icon={<Ban />} tone="danger" href="/sanciones/baneos" />
            <StatCard label="Facciones" value={s.organizations.factions} icon={<Shield />} hint={s.organizations.unclassifiedJobs ? 'Clasifica los trabajos en Facciones' : `${s.organizations.businesses} empresas`} href="/facciones" />
            <StatCard label="Mafias" value={s.organizations.mafias} icon={<Skull />} href="/mafias" />
            <StatCard label="Vehículos / propiedades" value={s.assets.vehicles} icon={<Car />} hint={`${s.assets.properties} propiedades registradas`} href="/vehiculos" />
          </div>
        )}
      </QueryState>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Section title="Jugadores conectados" description="Promedio y pico por intervalo (muestras del bridge)" className="xl:col-span-2">
          <QueryState query={charts} skeleton={<Skeleton className="h-60" />}>
            {(c) => <TimeAreaChart data={c.playersSeries} x="t" xFormat={tFmt} series={[{ key: 'avg', label: 'Promedio' }, { key: 'max', label: 'Pico' }]} />}
          </QueryState>
        </Section>
        <Section title="Estado de servicios">
          <QueryState query={status} skeleton={<Skeleton className="h-48" />}>
            {(st) => (
              <ul className="divide-y divide-border">
                <ServiceRow label="Servidor FiveM" ok={st.fivem.online} icon={<Server />} detail={st.fivem.online ? `Uptime ${fmtDuration(st.fivem.uptimeSeconds)}` : st.fivem.lastHeartbeatAt ? `Último dato ${fmtRelative(st.fivem.lastHeartbeatAt)}` : 'Sin datos'} />
                <ServiceRow label="Integración (bridge)" ok={st.fivem.bridgeConnected} icon={<Wifi />} detail={st.fivem.lastHeartbeatAt ? fmtRelative(st.fivem.lastHeartbeatAt) : '—'} />
                <ServiceRow label="MariaDB (FiveM)" ok={st.fivemDb.ok} icon={<Database />} detail={st.fivemDb.latencyMs !== null ? `${st.fivemDb.latencyMs} ms` : '—'} />
                <ServiceRow label="MariaDB (intranet)" ok={st.intranetDb.ok} icon={<Database />} detail={st.intranetDb.latencyMs !== null ? `${st.intranetDb.latencyMs} ms` : '—'} />
                <ServiceRow label="Redis" ok={st.redis.ok} icon={<Building2 />} detail={st.redis.kind === 'redis' ? 'Caché y eventos' : 'Modo memoria'} />
                <ServiceRow label="API de la intranet" ok icon={<House />} detail={`Uptime ${fmtDuration(st.apiUptimeSeconds)}`} />
              </ul>
            )}
          </QueryState>
        </Section>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Section title="Conexiones por horario" description="Promedio de jugadores por hora (hora de Argentina)">
          <QueryState query={charts} skeleton={<Skeleton className="h-60" />}>
            {(c) => <SimpleBarChart data={c.byHour.map((h) => ({ hora: `${String(h.hour).padStart(2, '0')} h`, avg: Number(h.avg) }))} x="hora" series={[{ key: 'avg', label: 'Promedio de jugadores' }]} />}
          </QueryState>
        </Section>
        <Section title="Crecimiento de la comunidad" description="Primeras conexiones registradas por día">
          <QueryState query={charts} skeleton={<Skeleton className="h-60" />}>
            {(c) => <SimpleBarChart data={c.growth.map((g) => ({ ...g, count: Number(g.count) }))} x="day" xFormat={(v) => v.slice(5)} series={[{ key: 'count', label: 'Jugadores nuevos' }]} />}
          </QueryState>
        </Section>
        <Section title="Sanciones por día" description="Todas las fuentes de sanciones, por tipo">
          <QueryState query={charts} skeleton={<Skeleton className="h-60" />}>
            {(c) => {
              // Máximo 4 tipos con color propio; el resto se agrupa en "Otros" (sin ciclar colores).
              const totals = new Map<string, number>();
              c.sanctions.forEach((r) => totals.set(r.type, (totals.get(r.type) ?? 0) + Number(r.count)));
              const top = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => k);
              const rows = c.sanctions.map((r) => ({ ...r, type: top.includes(r.type) ? r.type : 'Otros' }));
              const { data, keys } = pivot(rows, 'day', 'type', 'count');
              return <SimpleBarChart data={data} x="day" stacked xFormat={(v) => v.slice(5)} series={keys.map((k) => ({ key: k, label: k }))} />;
            }}
          </QueryState>
        </Section>
        <Section title="Rendimiento del equipo" description="Horas de servicio registradas en la intranet" className="lg:col-span-2 xl:col-span-1">
          <QueryState query={charts} skeleton={<Skeleton className="h-60" />}>
            {(c) => <SimpleBarChart layout="horizontal-bars" data={c.team.map((t) => ({ ...t, hours: Number(t.hours) }))} x="name" series={[{ key: 'hours', label: 'Horas' }]} />}
          </QueryState>
        </Section>
        <Section title="Actividad administrativa reciente" className="lg:col-span-2" actions={<Link href="/actividad" className="text-xs text-primary hover:underline">Ver todo</Link>}>
          <QueryState query={activity} skeleton={<Skeleton className="h-60" />}>
            {(rows) => rows.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Sin actividad registrada.</p> : (
              <ul className="divide-y divide-border">
                {rows.slice(0, 10).map((a) => (
                  <li key={a.uuid} className="flex items-center gap-3 py-2 text-sm">
                    <Badge variant="secondary" className="w-24 justify-center">{a.module}</Badge>
                    <span className="min-w-0 flex-1 truncate"><span className="font-medium">{a.actor_label ?? 'Sistema'}</span> · <span className="font-mono text-xs">{a.action}</span></span>
                    {a.status !== 'success' && <Badge variant="destructive">{a.status}</Badge>}
                    <span className="shrink-0 text-xs text-muted-foreground">{fmtRelative(a.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </QueryState>
        </Section>
      </div>
    </>
  );
}
