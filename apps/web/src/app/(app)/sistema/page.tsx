'use client';
import { Database, Server, Wifi } from 'lucide-react';
import { KeyValue, PageHeader, QueryState, Section } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { fmtDate, fmtDuration, fmtRelative } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Status { fivemDb: { ok: boolean; latencyMs: number | null; error?: string }; intranetDb: { ok: boolean; latencyMs: number | null; error?: string }; redis: { ok: boolean; kind: string }; fivem: { online: boolean; players: number; maxPlayers: number; uptimeSeconds: number | null; lastHeartbeatAt: string | null; serverName: string | null }; apiUptimeSeconds: number }
interface Details { node: string; memoryMb: number; env: string; bridge: { connected: boolean; lastHeartbeatAt: string | null; resources: Record<string, string> }; fivemWritesEnabled: boolean; geoip: boolean; redis: string; migrations: { version: string; name: string; applied_at: string }[]; actionQueue: { status: string; count: number }[] }

const ok = (b: boolean) => <Badge variant={b ? 'success' : 'destructive'}>{b ? 'Operativo' : 'Error'}</Badge>;

export default function SystemPage() {
  const status = useApi<Status>(['status'], '/status', { refetchInterval: 15_000 });
  const details = useApi<Details>(['system', 'details'], '/system/details', { refetchInterval: 30_000 });
  return (
    <>
      <PageHeader title="Estado del sistema" description="Salud de la API, bases de datos, Redis, FiveM y la cola de acciones del bridge." />
      <div className="grid gap-4 lg:grid-cols-3">
        <QueryState query={status}>
          {(s) => (
            <>
              <Section title="FiveM" actions={<Server className="size-4 text-muted-foreground" />}>
                <KeyValue items={[['Estado', ok(s.fivem.online)], ['Servidor', s.fivem.serverName ?? '—'], ['Jugadores', s.fivem.online ? `${s.fivem.players}/${s.fivem.maxPlayers}` : '—'], ['Uptime', fmtDuration(s.fivem.uptimeSeconds)], ['Último heartbeat', s.fivem.lastHeartbeatAt ? fmtRelative(s.fivem.lastHeartbeatAt) : 'Nunca']]} />
              </Section>
              <Section title="Bases de datos" actions={<Database className="size-4 text-muted-foreground" />}>
                <KeyValue items={[['MariaDB FiveM', <span key="f">{ok(s.fivemDb.ok)} {s.fivemDb.latencyMs !== null && `${s.fivemDb.latencyMs} ms`}</span>], ['MariaDB intranet', <span key="i">{ok(s.intranetDb.ok)} {s.intranetDb.latencyMs !== null && `${s.intranetDb.latencyMs} ms`}</span>], ['Redis', <span key="r">{ok(s.redis.ok)} {s.redis.kind}</span>], ['Uptime de la API', fmtDuration(s.apiUptimeSeconds)]]} />
              </Section>
            </>
          )}
        </QueryState>
        <QueryState query={details}>
          {(d) => (
            <>
              <Section title="Bridge e integración" actions={<Wifi className="size-4 text-muted-foreground" />}>
                <KeyValue items={[['Bridge', ok(d.bridge.connected)], ['Escritura FiveM', d.fivemWritesEnabled ? 'Habilitada' : 'Deshabilitada'], ['GeoIP', d.geoip ? 'Activo' : 'No configurado'], ['Node.js', `${d.node} · ${d.memoryMb} MB`]]} />
                {Object.keys(d.bridge.resources).length > 0 && <div className="mt-3 flex flex-wrap gap-1">{Object.entries(d.bridge.resources).map(([r, st]) => <Badge key={r} variant={st === 'started' ? 'success' : 'secondary'}>{r}: {st}</Badge>)}</div>}
              </Section>
              <Section title="Cola de acciones (7 días)">
                {d.actionQueue.length === 0 ? <p className="text-sm text-muted-foreground">Sin acciones.</p> : <ul className="grid gap-1 text-sm">{d.actionQueue.map((a) => <li key={a.status} className="flex justify-between"><span>{({ pending: 'Pendientes', executing: 'Ejecutando', completed: 'Completadas', failed: 'Fallidas', expired: 'Expiradas' } as Record<string, string>)[a.status] ?? a.status}</span><span className="tabular-nums">{a.count}</span></li>)}</ul>}
              </Section>
              <Section title="Migraciones aplicadas">
                <ul className="grid gap-1 text-xs">{d.migrations.map((m) => <li key={m.version} className="flex justify-between"><span className="font-mono">{m.name}</span><span className="text-muted-foreground">{fmtDate(m.applied_at)}</span></li>)}</ul>
              </Section>
            </>
          )}
        </QueryState>
      </div>
    </>
  );
}
