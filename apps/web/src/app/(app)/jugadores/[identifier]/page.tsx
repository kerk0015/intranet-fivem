'use client';
import { Activity, Backpack, Car, Clock, Coins, Fingerprint, Gavel, History, Info, TriangleAlert } from 'lucide-react';
import { CharacterAdmin } from '@/components/character-admin';
import Link from 'next/link';
import { use } from 'react';
import { EmptyState, KeyValue, Mono, PageHeader, QueryState, Section, SourceBadge } from '@/components/common';
import { HEALTH_ICONS, InventoryGrid, OnlineDot, PlayerActions, StatBar, type InvItem } from '@/components/player-bits';
import { Badge } from '@/components/ui/badge';
import { Avatar, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { Skeleton } from '@/components/ui/skeleton';
import { fmtDate, fmtDuration, fmtMoneyIC, fmtNumber } from '@/lib/format';
import { useApi, useCan } from '@/lib/hooks';

interface JobRef { name: string; label: string; grade: number | null; gradeLabel: string | null; isMaxGrade: boolean }
interface Player {
  identifier: string; name: string | null; firstname: string | null; lastname: string | null; dateOfBirth: string | null; sex: string | null; height: number | null; phone: string | null;
  avatar: string | null; fivemName: string | null; job: JobRef; job2: JobRef; group: string | null; inGameAdminLevel: number | null;
  mafias: { source: string; id: number; name: string; role: string; rank: number | null }[]; staffAccount: { userId: number; displayName: string } | null;
  connection: { online: boolean; source: string; serverId: number | null; lastServerIdDb: number | null; lastDisconnect: string | null; playtimeRaw: number | null; ping: number | null };
  state: {
    live: { health: number | null; maxHealth: number | null; armor: number | null; isDead: boolean | null; updatedAt: string } | null;
    lastRecorded: { health: number | null; maxHealth: number | null; armor: number | null; hunger: number | null; thirst: number | null; stress: number | null; isDead: boolean | null; recordedAt: string } | null;
    persisted: { armor: number | null; isDead: boolean; hunger: number | null; thirst: number | null; stress: number | null; stressSource: string | null; metadataValid: boolean };
  };
  stats: { kills: number | null; deaths: number | null; jailTime: number | null; jailReason: string | null };
  identifierWarnings: string[];
}

function JobLine({ j }: { j: JobRef }) {
  if (!j.name || j.name === 'unemployed') return <span className="text-muted-foreground">Desempleado</span>;
  return <span>{j.label} · {j.gradeLabel ?? `grado ${j.grade}`} {j.isMaxGrade && <Badge variant="violet">Jefatura</Badge>}</span>;
}

function StateTab({ p }: { p: Player }) {
  const live = p.state.live;
  const last = p.state.lastRecorded;
  const per = p.state.persisted;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Section title="Estado en tiempo real" description="Informado por intranet_bridge" actions={<SourceBadge live />}>
        {live ? (
          <div className="grid gap-3">
            <StatBar label="Vida" value={live.health} max={live.maxHealth ?? 200} icon={HEALTH_ICONS.health} color="bg-destructive" />
            <StatBar label="Chaleco" value={live.armor} max={100} icon={HEALTH_ICONS.armor} color="bg-primary" />
            <p className="text-xs text-muted-foreground">Estado: {live.isDead ? 'Muerto' : 'Vivo'} · actualizado {fmtDate(live.updatedAt, { timeStyle: 'medium' })}</p>
          </div>
        ) : <EmptyState title="Sin datos en vivo" description={p.connection.online ? 'El bridge no informó datos de este jugador.' : 'El jugador no está conectado. La vida solo puede leerse en vivo (no existe columna de vida en users).'} />}
      </Section>
      <Section title="Último estado registrado" description="Guardado por el bridge al desconectarse">
        {last ? (
          <div className="grid gap-3">
            <StatBar label="Vida" value={last.health} max={last.maxHealth ?? 200} icon={HEALTH_ICONS.health} color="bg-destructive" />
            <StatBar label="Chaleco" value={last.armor} icon={HEALTH_ICONS.armor} color="bg-primary" />
            <p className="text-xs text-muted-foreground">Registrado {fmtDate(last.recordedAt)}</p>
          </div>
        ) : <EmptyState title="No disponible" description="Aún no hay un último estado registrado por el bridge." />}
      </Section>
      <Section title="Datos persistidos en SQL" description="users.armor, users.is_dead, users.status" actions={<SourceBadge live={false} />}>
        <div className="grid gap-3">
          <StatBar label="Chaleco (users.armor)" value={per.armor} icon={HEALTH_ICONS.armor} color="bg-primary" />
          <StatBar label="Hambre" value={per.hunger} color="bg-warning" suffix="%" />
          <StatBar label="Sed" value={per.thirst} color="bg-sky-500" suffix="%" />
          <StatBar label={`Estrés${per.stressSource ? ` (${per.stressSource})` : ''}`} value={per.stress} icon={HEALTH_ICONS.stress} color="bg-secondary" suffix="%" />
          <p className="text-xs">Estado: {per.isDead ? <Badge variant="destructive">Muerto</Badge> : <Badge variant="success">Vivo</Badge>}</p>
        </div>
      </Section>
    </div>
  );
}

function InventoryTab({ id }: { id: string }) {
  const q = useApi<{ system: string; source: string; valid: boolean; items: InvItem[]; weapons: { name: string; ammo: number | null; components: string[]; durability: number | null; serial: string | null; registered: string | null; slot: number | null }[]; legacyLoadout: { source: string; count: number }; imageBaseUrl: string | null }>(['player', id, 'inventory'], `/players/${id}/inventory`);
  return (
    <QueryState query={q}>
      {(d) => (
        <div className="grid gap-4">
          <Section title="Inventario" description={`Sistema activo: ${d.system} (${d.source}). Objetos virtuales del juego.`}>
            {!d.valid && <p className="mb-3 text-xs text-warning">El JSON del inventario no es válido; se muestran solo las entradas legibles.</p>}
            <InventoryGrid items={d.items} imageBaseUrl={d.imageBaseUrl} />
          </Section>
          <Section title="Armas virtuales" description="Datos de metadata de ox_inventory">
            {d.weapons.length === 0 ? <EmptyState title="Sin armas" /> : (
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground"><tr><th className="py-2 text-left">Arma</th><th className="text-left">Serie</th><th className="text-left">Munición</th><th className="text-left">Durabilidad</th><th className="text-left">Componentes</th><th className="text-left">Registrada a</th></tr></thead>
                <tbody>{d.weapons.map((w, i) => (
                  <tr key={`${w.name}-${i}`} className="border-t border-border"><td className="py-2 font-medium">{w.name}</td><td><Mono>{w.serial ?? '—'}</Mono></td><td>{w.ammo ?? '—'}</td><td>{w.durability !== null ? `${Math.round(w.durability)}%` : '—'}</td><td>{w.components.length ? w.components.join(', ') : '—'}</td><td>{w.registered ?? '—'}</td></tr>
                ))}</tbody>
              </table></div>
            )}
          </Section>
          <p className="text-xs text-muted-foreground">{d.legacyLoadout.source}: {d.legacyLoadout.count} entradas (no se combinan con el inventario activo).</p>
        </div>
      )}
    </QueryState>
  );
}

function EconomyTab({ id }: { id: string }) {
  const q = useApi<{ accounts: { money: number | null; bank: number | null; black_money: number | null; extra: Record<string, number> }; pendingBills: { count: number; total: number; items: { id: number; label: string; amount: number; target: string }[] }; movements: { type: string; amount: number; balance: number; time: string }[]; vip: Record<string, unknown>[]; vipLevel: Record<string, unknown> | null }>(['player', id, 'economy'], `/players/${id}/economy`);
  return (
    <QueryState query={q}>
      {(d) => (
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[['Efectivo', d.accounts.money], ['Banco', d.accounts.bank], ['Dinero negro IC', d.accounts.black_money], ['Monedas VIP', d.accounts.extra['vip'] ?? null]].map(([l, v]) => (
              <div key={String(l)} className="rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{l}</p><p className="mt-1 text-lg font-semibold tabular-nums">{fmtMoneyIC(v as number | null)}</p></div>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Facturas pendientes" description={`${d.pendingBills.count} facturas · ${fmtMoneyIC(d.pendingBills.total)}`}>
              {d.pendingBills.items.length === 0 ? <EmptyState title="Sin facturas pendientes" /> : <ul className="divide-y divide-border text-sm">{d.pendingBills.items.map((b) => <li key={b.id} className="flex justify-between py-2"><span>{b.label} <span className="text-xs text-muted-foreground">({b.target})</span></span><span className="tabular-nums">{fmtMoneyIC(b.amount)}</span></li>)}</ul>}
            </Section>
            <Section title="Movimientos bancarios" description="Tabla banking (últimos 100)">
              {d.movements.length === 0 ? <EmptyState title="Sin movimientos registrados" /> : <ul className="divide-y divide-border text-sm">{d.movements.map((m, i) => <li key={i} className="flex justify-between py-2"><span>{m.type} · <span className="text-xs text-muted-foreground">{fmtDate(m.time)}</span></span><span className="tabular-nums">{fmtMoneyIC(m.amount)} → {fmtMoneyIC(m.balance)}</span></li>)}</ul>}
            </Section>
          </div>
          <Section title="Beneficios VIP">
            {d.vip.length === 0 && !d.vipLevel ? <EmptyState title="Sin beneficios VIP" /> : (
              <ul className="grid gap-2 text-sm">{d.vip.map((v, i) => <li key={i} className="rounded-lg border border-border p-3"><Badge variant="violet">{String(v['type_vip'])}</Badge> <span className="text-xs text-muted-foreground">({String(v['source'])}) · vence {fmtDate(v['expiration'] as string)}</span></li>)}
                {d.vipLevel && <li className="text-xs text-muted-foreground">Nivel VIP (vip_players): {String(d.vipLevel['viplevel'])}</li>}</ul>
            )}
          </Section>
        </div>
      )}
    </QueryState>
  );
}

function HistoryTab({ id }: { id: string }) {
  const q = useApi<{ sanctions: { source: string; source_id: string; type: string; reason: string; staff_name: string | null; created_at: string | null; status: string; expires_at: string | null }[]; warnsInUsers: Record<string, unknown>[]; jail: { time: number; reason: string | null }; tickets: { ticket_id: string; category: string; status: string; created_at: string }[]; cases: { id: number; title: string; status: string }[]; staffInterventions: { id: string; type: string; status: string; reason: string; created_at: string; requested_by: string }[]; ticketsNote: string | null }>(['player', id, 'history'], `/players/${id}/history`);
  return (
    <QueryState query={q}>
      {(d) => (
        <div className="grid gap-4 lg:grid-cols-2">
          <Section title="Sanciones, baneos y CK" description="Todas las fuentes, relacionadas por identificadores verificados" className="lg:col-span-2">
            {d.sanctions.length === 0 ? <EmptyState title="Sin sanciones registradas" /> : (
              <ul className="divide-y divide-border text-sm">{d.sanctions.map((s) => (
                <li key={`${s.source}-${s.source_id}`} className="flex flex-wrap items-center gap-2 py-2">
                  <Badge variant={s.type === 'ban' ? 'destructive' : 'warning'}>{s.type}</Badge>
                  <Link href={`/sanciones/${s.source}/${encodeURIComponent(s.source_id)}`} className="min-w-0 flex-1 truncate hover:underline">{s.reason}</Link>
                  <span className="text-xs text-muted-foreground">{s.staff_name ?? '—'} · {fmtDate(s.created_at)} · {s.source}</span>
                  <Badge variant={s.status === 'active' ? 'destructive' : 'secondary'}>{s.status}</Badge>
                </li>
              ))}</ul>
            )}
          </Section>
          <Section title="Advertencias (users.warns) y jail">
            <p className="text-sm">Advertencias registradas: <strong>{d.warnsInUsers.length}</strong></p>
            <p className="mt-1 text-sm">Jail administrativo: {d.jail.time > 0 ? `${d.jail.time} (${d.jail.reason ?? 'sin motivo'})` : 'No'}</p>
          </Section>
          <Section title="Tickets" description={d.ticketsNote ?? undefined}>
            {d.tickets.length === 0 ? <EmptyState title="Sin tickets" /> : <ul className="divide-y divide-border text-sm">{d.tickets.map((t) => <li key={t.ticket_id} className="flex justify-between py-2"><Link className="hover:underline" href={`/tickets/${encodeURIComponent(t.ticket_id)}`}>{t.ticket_id} · {t.category}</Link><Badge variant="secondary">{t.status}</Badge></li>)}</ul>}
          </Section>
          <Section title="Intervenciones del Staff" description="Acciones solicitadas desde la intranet">
            {d.staffInterventions.length === 0 ? <EmptyState title="Sin intervenciones" /> : <ul className="divide-y divide-border text-sm">{d.staffInterventions.map((a) => <li key={a.id} className="py-2"><Badge variant="outline">{a.type}</Badge> {a.reason} <span className="text-xs text-muted-foreground">· {a.requested_by} · {fmtDate(a.created_at)} · {a.status}</span></li>)}</ul>}
          </Section>
          <Section title="Expedientes internos">
            {d.cases.length === 0 ? <EmptyState title="Sin expedientes" /> : <ul className="divide-y divide-border text-sm">{d.cases.map((c) => <li key={c.id} className="py-2"><Link className="hover:underline" href={`/expedientes/${c.id}`}>#{c.id} {c.title}</Link> <Badge variant="secondary">{c.status}</Badge></li>)}</ul>}
          </Section>
        </div>
      )}
    </QueryState>
  );
}

function AssetsTab({ id }: { id: string }) {
  const q = useApi<{ vehicles: { plate: string; type: string; stored: number; impound: number | null; job: string | null }[]; houses: { id: number; house: string; keyholders: unknown[] }[]; properties: { id: number; name: string; price: number }[] }>(['player', id, 'assets'], `/players/${id}/assets`);
  return (
    <QueryState query={q}>
      {(d) => (
        <div className="grid gap-4 lg:grid-cols-2">
          <Section title={`Vehículos (${d.vehicles.length})`}>
            {d.vehicles.length === 0 ? <EmptyState title="Sin vehículos" /> : <ul className="divide-y divide-border text-sm">{d.vehicles.map((v) => <li key={v.plate} className="flex justify-between py-2"><Link className="font-mono hover:underline" href={`/vehiculos/${encodeURIComponent(v.plate)}`}>{v.plate}</Link><span className="flex gap-1">{Number(v.stored) === 1 ? <Badge variant="secondary">Guardado</Badge> : <Badge variant="outline">Fuera</Badge>}{Number(v.impound ?? 0) !== 0 && <Badge variant="destructive">Incautado</Badge>}</span></li>)}</ul>}
          </Section>
          <Section title="Propiedades">
            {d.houses.length + d.properties.length === 0 ? <EmptyState title="Sin propiedades" /> : <ul className="divide-y divide-border text-sm">{d.houses.map((h) => <li key={h.id} className="py-2"><Link className="hover:underline" href={`/propiedades?casa=${encodeURIComponent(h.house)}`}>{h.house}</Link> <span className="text-xs text-muted-foreground">· {h.keyholders.length} llaves</span></li>)}{d.properties.map((p) => <li key={`p${p.id}`} className="py-2">{p.name} · {fmtMoneyIC(p.price)}</li>)}</ul>}
          </Section>
        </div>
      )}
    </QueryState>
  );
}

function IdentifiersTab({ id }: { id: string }) {
  const q = useApi<{ entries: { type: string; value: string | null; raw?: string | null; source: string; verified: boolean; mismatch?: string | null }[] }>(['player', id, 'identifiers'], `/players/${id}/identifiers`);
  return (
    <QueryState query={q}>
      {(d) => (
        <Section title="Identificadores vinculados" description="Normalizados por tipo. La consulta queda registrada en auditoría.">
          <ul className="divide-y divide-border text-sm">{d.entries.map((e, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2 py-2">
              <Badge variant="outline" className="w-20 justify-center">{e.type}</Badge>
              <Mono>{e.value ?? e.raw ?? '—'}</Mono>
              <span className="text-xs text-muted-foreground">{e.source}</span>
              {e.verified ? <Badge variant="success">Verificado</Badge> : <Badge variant="secondary">Sin verificar</Badge>}
              {e.mismatch && <Badge variant="warning"><TriangleAlert /> Contiene un valor tipo {e.mismatch}</Badge>}
            </li>
          ))}</ul>
        </Section>
      )}
    </QueryState>
  );
}

function ConnectionsTab({ id }: { id: string }) {
  const q = useApi<{ sessions: { id: number; server_id: number | null; connected_at: string; disconnected_at: string | null; duration_seconds: number; disconnect_reason: string | null; ip_masked: string | null; country: string | null }[] }>(['player', id, 'connections'], `/players/${id}/connections`);
  return (
    <QueryState query={q}>
      {(d) => d.sessions.length === 0 ? <EmptyState title="Sin conexiones registradas" description="Las conexiones se registran desde que intranet_bridge está activo." /> : (
        <Section title="Conexiones de FiveM" description="IP enmascarada; país aproximado (GeoIP local) cuando está disponible">
          <ul className="divide-y divide-border text-sm">{d.sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 py-2">
              <span>{fmtDate(s.connected_at)}</span><span className="text-muted-foreground">→ {s.disconnected_at ? fmtDate(s.disconnected_at) : <Badge variant="success">Conectado</Badge>}</span>
              <span className="text-xs">{fmtDuration(s.duration_seconds)}</span><Mono>{s.ip_masked ?? '—'}</Mono>{s.country && <Badge variant="outline">{s.country}</Badge>}
              {s.disconnect_reason && <span className="text-xs text-muted-foreground">{s.disconnect_reason}</span>}
            </li>
          ))}</ul>
        </Section>
      )}
    </QueryState>
  );
}

export default function PlayerPage({ params }: { params: Promise<{ identifier: string }> }) {
  const { identifier } = use(params);
  const can = useCan();
  const q = useApi<Player>(['player', identifier], `/players/${identifier}`, { refetchInterval: 15_000 });
  return (
    <QueryState query={q} skeleton={<div className="grid gap-3"><Skeleton className="h-28" /><Skeleton className="h-80" /></div>}>
      {(p) => (
        <>
          <PageHeader title={p.name ?? 'Personaje sin nombre'} description={`Identifier: ${p.identifier}`} actions={<PlayerActions identifier={p.identifier} serverId={p.connection.serverId} />}>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <OnlineDot online={p.connection.online} />
              {p.connection.serverId !== null && <Badge variant="outline">ID de sesión {p.connection.serverId}</Badge>}
              <SourceBadge live={p.connection.source === 'bridge'} />
              {p.mafias.map((m) => <Badge key={`${m.source}${m.id}`} variant={m.role === 'boss' ? 'destructive' : 'secondary'}>{m.name}{m.role === 'boss' ? ' · Jefe' : ''}</Badge>)}
              {p.staffAccount && <Link href={`/staff/${p.staffAccount.userId}`}><Badge variant="violet">Staff: {p.staffAccount.displayName}</Badge></Link>}
            </div>
          </PageHeader>
          {p.identifierWarnings.map((w) => <p key={w} className="mb-3 flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning"><TriangleAlert className="size-4" />{w}</p>)}
          <Tabs defaultValue="general">
            <TabsList>
              <TabsTrigger value="general"><Info /> General</TabsTrigger>
              <TabsTrigger value="estado"><Activity /> Estado</TabsTrigger>
              {can('players.view_inventory') && <TabsTrigger value="inventario"><Backpack /> Inventario y armas</TabsTrigger>}
              {can('players.view_economy') && <TabsTrigger value="economia"><Coins /> Economía</TabsTrigger>}
              {can('players.view_history') && <TabsTrigger value="historial"><History /> Historial</TabsTrigger>}
              <TabsTrigger value="bienes"><Car /> Bienes</TabsTrigger>
              {can('connections.view') && <TabsTrigger value="conexiones"><Clock /> Conexiones</TabsTrigger>}
              {can('players.view_identifiers') && <TabsTrigger value="identificadores"><Fingerprint /> Identificadores</TabsTrigger>}
              <TabsTrigger value="admin"><Gavel /> Administración</TabsTrigger>
            </TabsList>
            <TabsContent value="general">
              <div className="grid gap-4 lg:grid-cols-3">
                <Section title="Personaje" className="lg:col-span-2">
                  <div className="flex gap-4">
                    <Avatar src={p.avatar} name={p.name ?? '?'} className="size-16 text-lg" />
                    <KeyValue items={[
                      ['Nombre IC', p.name], ['Nombre en FiveM / Steam', p.fivemName ?? 'Solo disponible en vivo'], ['Fecha de nacimiento', p.dateOfBirth], ['Sexo / altura', `${p.sex ?? '—'} · ${p.height ?? '—'} cm`],
                      ['Trabajo principal', <JobLine key="j" j={p.job} />], ['Trabajo secundario', <JobLine key="j2" j={p.job2} />],
                      ['Grupo ESX', p.group], ['Nivel admin in-game (users.admin)', p.inGameAdminLevel],
                    ]} />
                  </div>
                </Section>
                <Section title="Conexión">
                  <KeyValue items={[
                    ['Estado', <OnlineDot key="o" online={p.connection.online} />], ['ID actual de FiveM', p.connection.serverId ?? '—'], ['Ping', p.connection.ping !== null ? `${p.connection.ping} ms` : '—'],
                    ['Última desconexión', fmtDate(p.connection.lastDisconnect)], ['Tiempo acumulado (users.tiempo_acumulado)', `${fmtNumber(p.connection.playtimeRaw)} · unidad según el recurso`],
                    ['K/D', `${fmtNumber(p.stats.kills)} / ${fmtNumber(p.stats.deaths)}`],
                  ]} />
                </Section>
              </div>
            </TabsContent>
            <TabsContent value="estado"><StateTab p={p} /></TabsContent>
            <TabsContent value="inventario"><InventoryTab id={identifier} /></TabsContent>
            <TabsContent value="economia"><EconomyTab id={identifier} /></TabsContent>
            <TabsContent value="historial"><HistoryTab id={identifier} /></TabsContent>
            <TabsContent value="bienes"><AssetsTab id={identifier} /></TabsContent>
            <TabsContent value="conexiones"><ConnectionsTab id={identifier} /></TabsContent>
            <TabsContent value="identificadores"><IdentifiersTab id={identifier} /></TabsContent>
            <TabsContent value="admin"><CharacterAdmin identifier={identifier} /></TabsContent>
          </Tabs>
        </>
      )}
    </QueryState>
  );
}
