'use client';
import { JOB_CATEGORIES, JOB_CATEGORY_LABELS } from '@intranet/shared';
import { Crown } from 'lucide-react';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { ConfirmReason } from '@/components/confirm';
import { EmptyState, KeyValue, PageHeader, QueryState, Section } from '@/components/common';
import { OnlineDot } from '@/components/player-bits';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect } from '@/components/ui/input';
import { Switch, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { fmtDate, fmtMoneyIC } from '@/lib/format';
import { useAction, useApi, useCan } from '@/lib/hooks';

interface Detail {
  name: string; label: string; whitelisted: boolean; maxGrade: number | null;
  setting: { category: string; isOrganization: boolean; offDutyOf: string | null; logoUrl: string | null; active: boolean } | null; offDutyAliases: string[];
  grades: { grade: number; name: string; label: string; salary: number; members: number }[];
  members: { identifier: string; name: string; slot: string; grade: number; offDuty: boolean; isBoss: boolean; online: boolean | null }[];
  societyAccount: { name: string; money: number } | null;
  vehicles: { plate: string; stored: number; impound: number | null }[]; jobGarage: { vehicle_id: number; vehicle: string; plate: string | null }[];
  markers: { id: number; type: string; label: string | null; min_grade: number }[];
  history: { uuid: string; actor_label: string; action: string; reason: string; created_at: string }[];
}

function SettingsForm({ d }: { d: Detail }) {
  const [category, setCategory] = useState(d.setting?.category ?? 'other');
  const [isOrg, setIsOrg] = useState(d.setting?.isOrganization ?? false);
  const [offDutyOf, setOffDutyOf] = useState(d.setting?.offDutyOf ?? '');
  const [logo, setLogo] = useState(d.setting?.logoUrl ?? '');
  const [active, setActive] = useState(d.setting?.active ?? true);
  useEffect(() => { setCategory(d.setting?.category ?? 'other'); }, [d.setting?.category]);
  const save = useAction<Record<string, unknown>>({ method: 'PUT', path: `/factions/${d.name}/settings`, invalidate: [['factions']], success: 'Configuración guardada' });
  return (
    <Section title="Clasificación administrativa" description="Define si el trabajo es una organización (para jefaturas) y su categoría. Los alias fuera de servicio deben verificarse manualmente.">
      <div className="grid max-w-xl gap-3">
        <Field label="Categoría"><NativeSelect value={category} onChange={(e) => setCategory(e.target.value)}>{JOB_CATEGORIES.map((c) => <option key={c} value={c}>{JOB_CATEGORY_LABELS[c]}</option>)}</NativeSelect></Field>
        <label className="flex items-center gap-2 text-sm"><Switch checked={isOrg} onCheckedChange={setIsOrg} /> Es una organización (se calcula su jefatura)</label>
        <Field label="Variante fuera de servicio de…" hint="Solo si este trabajo es el «off duty» verificado de otro (p. ej. offpolice → police).">
          <Input value={offDutyOf} onChange={(e) => setOffDutyOf(e.target.value.trim())} placeholder="(ninguno)" />
        </Field>
        <Field label="Imagen institucional (URL HTTPS)"><Input value={logo} onChange={(e) => setLogo(e.target.value.trim())} placeholder="https://…" /></Field>
        <label className="flex items-center gap-2 text-sm"><Switch checked={active} onCheckedChange={setActive} /> Activa</label>
        <ConfirmReason title="Guardar clasificación" description="El cambio queda registrado en el historial de la facción." trigger={<Button className="w-fit">Guardar</Button>} loading={save.isPending}
          onConfirm={(reason) => save.mutateAsync({ category, isOrganization: isOrg, offDutyOf: offDutyOf || null, logoUrl: logo || null, active, notes: null, reason })} />
      </div>
    </Section>
  );
}

export default function FactionDetailPage({ params }: { params: Promise<{ job: string }> }) {
  const { job } = use(params);
  const can = useCan();
  const q = useApi<Detail>(['factions', 'detail', job], `/factions/${job}`);
  return (
    <QueryState query={q}>
      {(d) => {
        const bosses = d.members.filter((m) => m.isBoss);
        return (
          <>
            <PageHeader title={d.label} description={`Trabajo «${d.name}»${d.offDutyAliases.length ? ` · alias fuera de servicio: ${d.offDutyAliases.join(', ')}` : ''}`}>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {d.setting ? <Badge variant="outline">{JOB_CATEGORY_LABELS[d.setting.category as keyof typeof JOB_CATEGORY_LABELS]}</Badge> : <Badge variant="warning">Sin clasificar</Badge>}
                {d.whitelisted && <Badge variant="secondary">Whitelist</Badge>}
                {d.setting && !d.setting.active && <Badge variant="secondary">Inactiva</Badge>}
              </div>
            </PageHeader>
            <Tabs defaultValue="resumen">
              <TabsList>
                <TabsTrigger value="resumen">Resumen</TabsTrigger>
                <TabsTrigger value="integrantes">Integrantes ({d.members.length})</TabsTrigger>
                <TabsTrigger value="rangos">Organigrama y rangos</TabsTrigger>
                <TabsTrigger value="recursos">Vehículos y recursos</TabsTrigger>
                <TabsTrigger value="historial">Historial</TabsTrigger>
                {can('factions.manage') && <TabsTrigger value="config">Configuración</TabsTrigger>}
              </TabsList>
              <TabsContent value="resumen">
                <div className="grid gap-4 lg:grid-cols-2">
                  <Section title="Jefatura" description={`Grado máximo definido: ${d.maxGrade ?? '—'}`}>
                    {bosses.length === 0 ? <p className="text-sm text-warning">Jefatura vacante</p> : <ul className="grid gap-2">{bosses.map((b) => <li key={b.identifier} className="flex items-center justify-between"><Link href={`/jugadores/${b.identifier}`} className="flex items-center gap-2 text-sm hover:underline"><Crown className="size-4 text-warning" />{b.name}</Link><OnlineDot online={b.online} /></li>)}</ul>}
                  </Section>
                  <Section title="Datos">
                    <KeyValue items={[['Integrantes', d.members.length], ['Conectados', d.members.some((m) => m.online === null) ? 'No disponible' : d.members.filter((m) => m.online).length], ['Rangos definidos', d.grades.length], ['Cuenta de sociedad', d.societyAccount ? fmtMoneyIC(d.societyAccount.money) : 'Sin cuenta compartida']]} />
                  </Section>
                </div>
              </TabsContent>
              <TabsContent value="integrantes">
                <Section title="Integrantes">
                  {d.members.length === 0 ? <EmptyState title="Sin integrantes" /> : (
                    <ul className="divide-y divide-border">{d.members.map((m) => (
                      <li key={`${m.identifier}-${m.slot}`} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                        <Link href={`/jugadores/${m.identifier}`} className="min-w-0 flex-1 truncate hover:underline">{m.name || m.identifier}</Link>
                        <Badge variant="outline">Grado {m.grade}</Badge>
                        {m.isBoss && <Badge variant="violet">Jefe</Badge>}{m.slot === 'job2' && <Badge variant="secondary">Secundario</Badge>}{m.offDuty && <Badge variant="secondary">Fuera de servicio</Badge>}
                        <OnlineDot online={m.online} />
                      </li>
                    ))}</ul>
                  )}
                </Section>
              </TabsContent>
              <TabsContent value="rangos">
                <Section title="Organigrama por rangos" description="Del grado más alto al más bajo · salarios IC">
                  <ol className="grid gap-2">{d.grades.map((g, i) => (
                    <li key={g.grade} className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm" style={{ marginLeft: `${Math.min(i, 6) * 12}px` }}>
                      <Badge variant={i === 0 ? 'violet' : 'outline'} className="w-12 justify-center">{g.grade}</Badge>
                      <span className="flex-1">{g.label || g.name}</span>
                      <span className="text-xs text-muted-foreground">{g.members} integrantes</span>
                      <span className="w-28 text-right tabular-nums">{fmtMoneyIC(g.salary)}</span>
                    </li>
                  ))}</ol>
                </Section>
              </TabsContent>
              <TabsContent value="recursos">
                <div className="grid gap-4 lg:grid-cols-2">
                  <Section title="Vehículos de la organización" description="owned_vehicles.job y garaje de trabajo (jobs_garages)">
                    {d.vehicles.length + d.jobGarage.length === 0 ? <EmptyState title="Sin vehículos" /> : <ul className="divide-y divide-border text-sm">
                      {d.vehicles.map((v) => <li key={v.plate} className="py-2"><Link className="font-mono hover:underline" href={`/vehiculos/${encodeURIComponent(v.plate)}`}>{v.plate}</Link></li>)}
                      {d.jobGarage.map((v) => <li key={`g${v.vehicle_id}`} className="py-2">{v.vehicle} <span className="text-xs text-muted-foreground">(garaje de trabajo{v.plate ? ` · ${v.plate}` : ''})</span></li>)}
                    </ul>}
                  </Section>
                  <Section title="Recursos virtuales" description="Puntos configurados en jobs_data">
                    {d.markers.length === 0 ? <EmptyState title="Sin recursos configurados" /> : <ul className="divide-y divide-border text-sm">{d.markers.map((m) => <li key={m.id} className="flex justify-between py-2"><span>{m.label ?? m.type}</span><Badge variant="outline">{m.type} · grado ≥ {m.min_grade}</Badge></li>)}</ul>}
                  </Section>
                </div>
              </TabsContent>
              <TabsContent value="historial">
                <Section title="Historial de modificaciones">
                  {d.history.length === 0 ? <EmptyState title="Sin modificaciones registradas" /> : <ul className="divide-y divide-border text-sm">{d.history.map((h) => <li key={h.uuid} className="py-2"><span className="font-medium">{h.actor_label}</span> · {h.action} · <span className="text-muted-foreground">{h.reason}</span> <span className="text-xs text-muted-foreground">{fmtDate(h.created_at)}</span></li>)}</ul>}
                </Section>
              </TabsContent>
              <TabsContent value="config"><SettingsForm d={d} /></TabsContent>
            </Tabs>
          </>
        );
      }}
    </QueryState>
  );
}
