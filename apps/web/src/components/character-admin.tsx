'use client';
import { Car, Coins, Lock, PackageX, ShieldCheck, Unlock } from 'lucide-react';
import { useState } from 'react';
import { KeyValue, QueryState, Section, SourceBadge } from './common';
import { ConfirmReason } from './confirm';
import { DataTable } from './data-table';
import { OP_KIND_LABEL, OpStatus } from './op-status';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Field, Input, NativeSelect } from './ui/input';
import { Switch } from './ui/misc';
import { api } from '@/lib/api';
import { fmtDate, fmtNumber } from '@/lib/format';
import { useAction, useApi, useRealtimeInvalidate } from '@/lib/hooks';

interface Admin {
  identifier: string; name: string | null; online: boolean; serverId: number | null;
  coins: { account: string; balance: number | null; source: string };
  staffLevel: { admin: number; tempAdmin: number; label: string };
  jailColumns: { jailTime: number; jailReason: string | null; note: string };
  jailRecords: { id: number; minutes: number; reason: string; status: string; jailed_at: string; release_at: string | null; released_at: string | null; release_reason: string | null; error: string | null; jailed_by: string | null; released_by: string | null; release_pending: number }[];
  operations: { id: number; kind: string; status: string; amount: number | null; balance_before: number | null; balance_after: number | null; plate: string | null; model: string | null; reason: string; error: string | null; created_at: string; requested_by: string | null }[];
  can: { coins: boolean; clearInventory: boolean; vehicle: boolean; jail: boolean; staffRank: boolean };
}

const SENT = 'Solicitud enviada a FiveM. El resultado real aparecerá en el historial.';

/** Acciones administrativas sobre el personaje. Todas se ejecutan en FiveM vía intranet_bridge y quedan auditadas. */
export function CharacterAdmin({ identifier }: { identifier: string }) {
  const key = ['character-admin', identifier];
  const q = useApi<Admin>(key, `/characters/${identifier}/admin`);
  useRealtimeInvalidate(['action:update'], [key]);
  const inv = [key, ['operations']];
  const coins = useAction<{ amount: number; reason: string }>({ path: `/characters/${identifier}/coins`, invalidate: inv, success: SENT });
  const clear = useAction<{ includeStashes: boolean; reason: string; confirmIdentifier: string }>({ path: `/characters/${identifier}/clear-inventory`, invalidate: inv, success: SENT });
  const vehicle = useAction<Record<string, unknown>, { plate: string }>({ path: `/characters/${identifier}/vehicles`, invalidate: inv, success: (r) => `Vehículo solicitado con matrícula ${r.plate}. ${SENT}` });
  const jail = useAction<{ minutes: number; reason: string }>({ path: `/characters/${identifier}/jail`, invalidate: inv, success: SENT });
  const release = useAction<{ recordId: number; reason: string }>({ path: (b) => `/characters/${identifier}/jail/${b.recordId}/release`, invalidate: inv, success: SENT });

  const [amount, setAmount] = useState('');
  const [stashes, setStashes] = useState(false);
  const [confirmId, setConfirmId] = useState('');
  const [model, setModel] = useState('');
  const [plate, setPlate] = useState('');
  const [plateState, setPlateState] = useState<null | boolean>(null);
  const [vtype, setVtype] = useState('car');
  const [color, setColor] = useState('');
  const [unknownModel, setUnknownModel] = useState(false);
  const [minutes, setMinutes] = useState('30');
  const models = useApi<{ model: string; name: string; category: string | null }[]>(['vehicle-models', model], q.data?.can.vehicle && model.length >= 2 ? `/characters/vehicle-models?q=${encodeURIComponent(model)}` : null);

  return (
    <QueryState query={q}>
      {(d) => {
        const activeJail = d.jailRecords.find((j) => j.status === 'active' || j.status === 'pending');
        const amountN = Number(amount);
        const plateValid = !plate || /^[A-Z0-9 ]{1,8}$/.test(plate);
        return (
          <div className="grid gap-4">
            <div className="grid gap-4 lg:grid-cols-2">
              <Section title="Coins" description={`Cuenta ESX «${d.coins.account}» (users.accounts)`} actions={<SourceBadge live={false} />}>
                <KeyValue items={[['Saldo persistido', d.coins.balance === null ? 'No disponible' : fmtNumber(d.coins.balance)], ['Conectado', d.online ? `Sí (ID ${d.serverId})` : 'No (se escribe en la base con control de concurrencia)']]} />
                {d.can.coins && (
                  <div className="mt-3 flex items-end gap-2">
                    <Field label="Cantidad"><Input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} className="w-36" /></Field>
                    <ConfirmReason title={`Entregar ${fmtNumber(amountN || 0)} coins`} description={`A ${d.name ?? identifier}. Queda en el historial con saldo anterior y posterior.`} loading={coins.isPending}
                      trigger={<Button disabled={!Number.isInteger(amountN) || amountN < 1}><Coins /> Entregar</Button>}
                      onConfirm={(reason) => coins.mutateAsync({ amount: amountN, reason }).then(() => setAmount(''))} />
                  </div>
                )}
              </Section>

              <Section title="Limpiar inventario" description="ox_inventory: se vacía en memoria (si está conectado) y en users.inventory, para que no se recupere al reconectar.">
                {d.can.clearInventory ? (
                  <div className="grid gap-2">
                    <label className="flex items-center gap-2 text-sm"><Switch checked={stashes} onCheckedChange={setStashes} /> Incluir depósitos personales (ox_inventory con owner = personaje)</label>
                    <ConfirmReason title="Limpiar inventario" destructive loading={clear.isPending} description="Acción irreversible. Escribe los primeros 8 caracteres del identificador para confirmar."
                      trigger={<Button variant="outline"><PackageX /> Limpiar inventario</Button>}
                      onConfirm={(reason) => clear.mutateAsync({ includeStashes: stashes, reason, confirmIdentifier: confirmId }).then(() => setConfirmId(''))}>
                      <Field label={`Confirmación: escribe «${identifier.slice(0, 8)}»`}><Input value={confirmId} onChange={(e) => setConfirmId(e.target.value.trim())} className="font-mono" /></Field>
                    </ConfirmReason>
                  </div>
                ) : <p className="text-sm text-muted-foreground">Requiere Head Staff o superior.</p>}
              </Section>

              {d.can.vehicle && (
                <Section title="Entregar vehículo" description="Se registra en owned_vehicles (guardado en el garaje) con matrícula única.">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Field label="Modelo"><Input value={model} list="vehicle-models" onChange={(e) => setModel(e.target.value.toLowerCase())} placeholder="sultan" /></Field>
                    <datalist id="vehicle-models">{models.data?.map((m) => <option key={m.model} value={m.model}>{m.name}</option>)}</datalist>
                    <Field label="Matrícula (vacío = automática)" {...(plateState === false ? { error: 'Matrícula en uso' } : !plateValid ? { error: 'Hasta 8 letras/números' } : {})}>
                      <Input value={plate} maxLength={8} onChange={(e) => { setPlate(e.target.value.toUpperCase()); setPlateState(null); }}
                        onBlur={() => { if (plate && plateValid) void api<{ available: boolean }>(`/characters/plates/${encodeURIComponent(plate)}`).then((r) => setPlateState(r.available)).catch(() => setPlateState(null)); }} />
                    </Field>
                    <Field label="Tipo"><NativeSelect value={vtype} onChange={(e) => setVtype(e.target.value)}><option value="car">Auto</option><option value="boat">Barco</option><option value="heli">Helicóptero</option><option value="plane">Avión</option></NativeSelect></Field>
                    <Field label="Color principal (opcional)"><Input type="color" value={color || '#000000'} onChange={(e) => setColor(e.target.value)} className="h-9 w-20 p-1" /></Field>
                  </div>
                  <label className="mt-2 flex items-center gap-2 text-sm"><Switch checked={unknownModel} onCheckedChange={setUnknownModel} /> Modelo addon no listado en la tabla vehicles</label>
                  <ConfirmReason title={`Entregar ${model || 'vehículo'}`} description={`A ${d.name ?? identifier}${plate ? ` con matrícula ${plate}` : ''}.`} loading={vehicle.isPending}
                    trigger={<Button className="mt-3" disabled={!/^[a-z0-9_]{2,32}$/.test(model) || !plateValid || plateState === false}><Car /> Entregar vehículo</Button>}
                    onConfirm={(reason) => {
                      const hex = color.replace('#', '');
                      const props = color ? { customPrimaryColor: { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16) } } : {};
                      return vehicle.mutateAsync({ model, plate: plate || undefined, type: vtype, props, allowUnknownModel: unknownModel, reason }).then(() => { setPlate(''); setPlateState(null); });
                    }} />
                </Section>
              )}

              <Section title="Prisión" description="Ejecutada por el recurso de cárcel del servidor a través del adaptador de intranet_bridge.">
                <KeyValue items={[['users.jail_time', fmtNumber(d.jailColumns.jailTime)], ['users.jail_reason', d.jailColumns.jailReason ?? '—'], ['Estado', activeJail ? <OpStatus status={activeJail.status} /> : 'Libre']]} />
                <p className="mt-1 text-xs text-muted-foreground">{d.jailColumns.note}</p>
                {d.can.jail && !activeJail && (
                  <div className="mt-3 flex items-end gap-2">
                    <Field label="Minutos"><NativeSelect value={minutes} onChange={(e) => setMinutes(e.target.value)} className="w-32">{[10, 30, 60, 120, 240, 720, 1440].map((m) => <option key={m} value={m}>{m >= 60 ? `${m / 60} h` : `${m} min`}</option>)}</NativeSelect></Field>
                    <ConfirmReason title={`Encarcelar ${minutes} minutos`} description={d.online ? 'Se aplica en el juego al instante.' : 'Está desconectado: el recurso de cárcel lo aplicará según su configuración.'} destructive loading={jail.isPending}
                      trigger={<Button variant="outline"><Lock /> Encarcelar</Button>} onConfirm={(reason) => jail.mutateAsync({ minutes: Number(minutes), reason })} />
                  </div>
                )}
                {d.can.jail && activeJail && activeJail.status === 'active' && !activeJail.release_pending && (
                  <ConfirmReason title="Liberar" description="Se solicita la liberación al recurso de cárcel." loading={release.isPending}
                    trigger={<Button variant="outline" className="mt-3"><Unlock /> Liberar</Button>} onConfirm={(reason) => release.mutateAsync({ recordId: activeJail.id, reason })} />
                )}
              </Section>
            </div>

            <Section title="Rango administrativo IC" actions={<Badge variant="violet"><ShieldCheck /> {d.staffLevel.label}</Badge>}>
              <p className="text-sm text-muted-foreground">admin = {d.staffLevel.admin}, temp_admin = {d.staffLevel.tempAdmin}. Los cambios se gestionan desde «Rangos IC del Staff».</p>
            </Section>

            <Section title="Historial de prisión">
              <DataTable rows={d.jailRecords} rowKey={(r) => String(r.id)} emptyTitle="Sin registros" columns={[
                { id: 'when', header: 'Fecha', cell: ({ row }) => fmtDate(row.original.jailed_at) },
                { id: 'min', header: 'Duración', cell: ({ row }) => `${row.original.minutes} min` },
                { id: 'status', header: 'Estado', cell: ({ row }) => <div><OpStatus status={row.original.status} />{row.original.error && <p className="text-xs text-muted-foreground">{row.original.error}</p>}</div> },
                { id: 'by', header: 'Staff', cell: ({ row }) => row.original.jailed_by ?? '—' },
                { id: 'reason', header: 'Motivo', cell: ({ row }) => <span className="text-xs">{row.original.reason}</span> },
                { id: 'rel', header: 'Liberación', cell: ({ row }) => row.original.released_at ? `${fmtDate(row.original.released_at)} · ${row.original.released_by ?? 'automática'}` : row.original.release_at ? `Prevista ${fmtDate(row.original.release_at)}` : '—' },
              ]} />
            </Section>

            <Section title="Historial de operaciones">
              <DataTable rows={d.operations} rowKey={(r) => String(r.id)} emptyTitle="Sin operaciones" columns={[
                { id: 'when', header: 'Fecha', cell: ({ row }) => fmtDate(row.original.created_at) },
                { id: 'kind', header: 'Operación', cell: ({ row }) => OP_KIND_LABEL[row.original.kind] ?? row.original.kind },
                { id: 'detail', header: 'Detalle', cell: ({ row }) => {
                  const o = row.original;
                  if (o.kind === 'coins') return `${fmtNumber(o.amount)}${o.balance_before !== null ? ` (${fmtNumber(o.balance_before)} → ${fmtNumber(o.balance_after)})` : ''}`;
                  if (o.kind === 'vehicle') return `${o.model} · ${o.plate}`;
                  return o.amount ?? '—';
                } },
                { id: 'status', header: 'Resultado', cell: ({ row }) => <div><OpStatus status={row.original.status} />{row.original.error && <p className="max-w-xs text-xs text-muted-foreground">{row.original.error}</p>}</div> },
                { id: 'by', header: 'Staff', cell: ({ row }) => row.original.requested_by ?? '—' },
                { id: 'reason', header: 'Motivo', cell: ({ row }) => <span className="text-xs">{row.original.reason}</span> },
              ]} />
            </Section>
          </div>
        );
      }}
    </QueryState>
  );
}
