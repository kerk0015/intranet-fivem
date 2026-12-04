'use client';
import type { VipReward } from '@intranet/shared';
import type { ColumnDef } from '@tanstack/react-table';
import { Ban, Copy, Download, Plus, Power, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common';
import { ConfirmReason } from '@/components/confirm';
import { DataTable, useServerTable } from '@/components/data-table';
import { OpStatus } from '@/components/op-status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { qs } from '@/lib/api';
import { fmtDate, fmtNumber } from '@/lib/format';
import { useAction, useApi, useCan, useRealtimeInvalidate } from '@/lib/hooks';

interface CodeRow {
  id: number; code_hint: string; batch_id: string; category: string; reward: VipReward; max_uses: number; uses: number; per_player_limit: number;
  starts_at: string | null; expires_at: string | null; status: 'active' | 'disabled' | 'revoked'; note: string | null; created_at: string; created_by: string | null;
  status_changed_by: string | null; status_reason: string | null; is_expired: boolean; uncertain: number;
}
interface RedRow { id: string; code_hint: string; category: string; identifier: string; character_name: string | null; status: string; reward: VipReward; error: string | null; created_at: string; finished_at: string | null }

function rewardText(r: VipReward): string {
  const p: string[] = [];
  if (r.coins) p.push(`${fmtNumber(r.coins)} coins`);
  if (r.money) p.push(`$${fmtNumber(r.money)} efectivo`);
  if (r.bank) p.push(`$${fmtNumber(r.bank)} banco`);
  for (const i of r.items ?? []) p.push(`${i.count}× ${i.name}`);
  if (r.vehicle) p.push(`Vehículo ${r.vehicle.model}`);
  return p.join(' · ');
}

const CODE_STATUS: Record<string, { label: string; variant: 'success' | 'secondary' | 'destructive' | 'warning' }> = {
  active: { label: 'Activo', variant: 'success' }, disabled: { label: 'Desactivado', variant: 'secondary' }, revoked: { label: 'Revocado', variant: 'destructive' },
};

function GenerateDialog({ onGenerated }: { onGenerated: (codes: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ count: 1, category: '', maxUses: 1, perPlayerLimit: 1, coins: '', money: '', bank: '', items: '', vehicle: '', label: '', expiresAt: '', startsAt: '', note: '', reason: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  const gen = useAction<unknown, { codes: string[] }>({ path: '/vip-codes', invalidate: [['vip-codes']], success: (r) => `${r.codes.length} código(s) generado(s)`, onSuccess: (r) => { setOpen(false); onGenerated(r.codes); } });
  const items = f.items.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [name, count] = l.split(/[\sx×:,]+/); return { name: name ?? '', count: Number(count ?? 1) }; });
  const itemsValid = items.every((i) => /^[a-zA-Z0-9_]{1,64}$/.test(i.name) && Number.isInteger(i.count) && i.count > 0);
  const num = (v: string) => (v ? Number(v) : undefined);
  const reward: Record<string, unknown> = {};
  if (num(f.coins)) reward['coins'] = num(f.coins);
  if (num(f.money)) reward['money'] = num(f.money);
  if (num(f.bank)) reward['bank'] = num(f.bank);
  if (items.length) reward['items'] = items;
  if (f.vehicle.trim()) reward['vehicle'] = { model: f.vehicle.trim().toLowerCase(), type: 'car' };
  if (f.label.trim()) reward['label'] = f.label.trim();
  const errors: string[] = [];
  if (!/^[\p{L}0-9 _-]{2,40}$/u.test(f.category)) errors.push('Categoría: 2 a 40 caracteres');
  if (!reward['coins'] && !reward['money'] && !reward['bank'] && !items.length && !reward['vehicle']) errors.push('La recompensa no puede estar vacía');
  if (!itemsValid) errors.push('Objetos: una línea por objeto, «nombre cantidad»');
  if (f.vehicle && !/^[a-z0-9_]{2,32}$/i.test(f.vehicle.trim())) errors.push('Modelo de vehículo inválido');
  if (f.perPlayerLimit > f.maxUses) errors.push('El límite por jugador no puede superar los usos totales');
  if (f.reason.trim().length < 5) errors.push('Motivo obligatorio (mín. 5 caracteres)');
  const iso = (v: string) => (v ? new Date(v).toISOString() : null);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button onClick={() => setOpen(true)}><Plus /> Generar códigos</Button>
      <DialogContent title="Generar códigos VIP" description="Los códigos se muestran una sola vez: guárdalos o descárgalos antes de cerrar.">
        <div className="grid max-h-[65vh] gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
          <Field label="Cantidad de códigos"><Input type="number" min={1} max={200} value={f.count} onChange={(e) => setF((s) => ({ ...s, count: Number(e.target.value) }))} /></Field>
          <Field label="Categoría"><Input value={f.category} onChange={set('category')} placeholder="Evento, Tebex, Sorteo…" maxLength={40} /></Field>
          <Field label="Usos totales por código" hint="1 = un solo uso"><Input type="number" min={1} value={f.maxUses} onChange={(e) => setF((s) => ({ ...s, maxUses: Number(e.target.value) }))} /></Field>
          <Field label="Límite por personaje"><Input type="number" min={1} value={f.perPlayerLimit} onChange={(e) => setF((s) => ({ ...s, perPlayerLimit: Number(e.target.value) }))} /></Field>
          <Field label="Coins"><Input type="number" min={0} value={f.coins} onChange={set('coins')} /></Field>
          <Field label="Dinero en efectivo"><Input type="number" min={0} value={f.money} onChange={set('money')} /></Field>
          <Field label="Banco"><Input type="number" min={0} value={f.bank} onChange={set('bank')} /></Field>
          <Field label="Vehículo (modelo)" hint="Se registra en owned_vehicles con matrícula única"><Input value={f.vehicle} onChange={set('vehicle')} placeholder="sultan" /></Field>
          <div className="sm:col-span-2"><Field label="Objetos (uno por línea: nombre cantidad)"><Textarea value={f.items} onChange={set('items')} placeholder={'bread 5\nwater 5'} /></Field></div>
          <Field label="Texto para el jugador (opcional)"><Input value={f.label} onChange={set('label')} maxLength={80} /></Field>
          <Field label="Nota interna (opcional)"><Input value={f.note} onChange={set('note')} maxLength={255} /></Field>
          <Field label="Válido desde (opcional)"><Input type="datetime-local" value={f.startsAt} onChange={set('startsAt')} /></Field>
          <Field label="Expira (opcional)"><Input type="datetime-local" value={f.expiresAt} onChange={set('expiresAt')} /></Field>
          <div className="sm:col-span-2"><Field label="Motivo (queda en auditoría)"><Textarea value={f.reason} onChange={set('reason')} /></Field></div>
        </div>
        {errors.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-destructive">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
          <Button disabled={errors.length > 0} loading={gen.isPending} onClick={() => gen.mutate({
            count: f.count, category: f.category.trim(), reward, maxUses: f.maxUses, perPlayerLimit: f.perPlayerLimit,
            startsAt: iso(f.startsAt), expiresAt: iso(f.expiresAt), note: f.note.trim() || null, reason: f.reason.trim(),
          })}>Generar</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NewCodes({ codes, onClose }: { codes: string[]; onClose: () => void }) {
  const text = codes.join('\n');
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title="Códigos generados" description="Esta es la única vez que se muestran. En la intranet solo se guarda una huella irreversible.">
        <pre className="max-h-72 overflow-auto rounded-md bg-muted p-3 font-mono text-sm">{text}</pre>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => { void navigator.clipboard.writeText(text).then(() => toast.success('Copiados')); }}><Copy /> Copiar</Button>
          <Button variant="outline" onClick={() => {
            const url = URL.createObjectURL(new Blob([text + '\n'], { type: 'text/plain' }));
            const a = document.createElement('a'); a.href = url; a.download = `codigos-vip-${new Date().toISOString().slice(0, 10)}.txt`; a.click(); URL.revokeObjectURL(url);
          }}><Download /> Descargar .txt</Button>
          <Button onClick={onClose}>Ya los guardé</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function VipCodesPage() {
  const can = useCan();
  const manage = can('vip_codes.manage');
  const table = useServerTable();
  const rtable = useServerTable();
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [rstatus, setRstatus] = useState('');
  const [fresh, setFresh] = useState<string[] | null>(null);
  const { state } = table;
  const codes = useApi<{ items: CodeRow[]; total: number; categories: string[] }>(['vip-codes', state, status, category], `/vip-codes${qs({ page: state.page, pageSize: state.pageSize, q: state.q, status, category })}`);
  const reds = useApi<{ items: RedRow[]; total: number }>(['vip-codes', 'red', rtable.state, rstatus], `/vip-codes/redemptions${qs({ page: rtable.state.page, pageSize: rtable.state.pageSize, q: rtable.state.q, status: rstatus })}`);
  useRealtimeInvalidate(['operation:update'], [['vip-codes']]);
  const setSt = useAction<{ id: number; status: string; reason: string }>({ path: (b) => `/vip-codes/${b.id}/status`, invalidate: [['vip-codes']], success: 'Estado actualizado' });
  const resolve = useAction<{ id: string; outcome: string; reason: string }>({ path: (b) => `/vip-codes/redemptions/${b.id}/resolve`, invalidate: [['vip-codes']], success: 'Canje resuelto' });

  const columns: ColumnDef<CodeRow, unknown>[] = [
    { id: 'code', header: 'Código', cell: ({ row }) => <span className="font-mono text-xs">MR-…{row.original.code_hint}</span> },
    { id: 'cat', header: 'Categoría', cell: ({ row }) => <Badge variant="outline">{row.original.category}</Badge> },
    { id: 'reward', header: 'Recompensa', cell: ({ row }) => <span className="text-sm">{rewardText(row.original.reward)}</span> },
    { id: 'uses', header: 'Usos', cell: ({ row }) => <span className="tabular-nums">{row.original.uses}/{row.original.max_uses} <span className="text-xs text-muted-foreground">(máx. {row.original.per_player_limit}/pj)</span></span> },
    { id: 'status', header: 'Estado', cell: ({ row }) => {
      const r = row.original; const s = CODE_STATUS[r.status]!;
      return <div className="flex flex-wrap gap-1"><Badge variant={s.variant}>{s.label}</Badge>{r.is_expired && r.status === 'active' && <Badge variant="warning">Expirado</Badge>}{r.status === 'active' && r.uses >= r.max_uses && <Badge variant="secondary">Agotado</Badge>}{r.uncertain > 0 && <Badge variant="warning">{r.uncertain} por revisar</Badge>}</div>;
    } },
    { id: 'exp', header: 'Vigencia', cell: ({ row }) => <span className="text-xs">{row.original.starts_at ? `${fmtDate(row.original.starts_at)} → ` : ''}{row.original.expires_at ? fmtDate(row.original.expires_at) : 'Sin vencimiento'}</span> },
    { id: 'by', header: 'Generado', cell: ({ row }) => <span className="text-xs">{row.original.created_by ?? '—'}<br />{fmtDate(row.original.created_at)}</span> },
    ...(manage ? [{ id: 'actions', header: '', cell: ({ row }: { row: { original: CodeRow } }) => row.original.status === 'revoked' ? null : (
      <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
        <ConfirmReason title={row.original.status === 'active' ? 'Desactivar código' : 'Reactivar código'} description="Se puede revertir más tarde." loading={setSt.isPending}
          trigger={<Button size="sm" variant="ghost" aria-label="Activar o desactivar"><Power /></Button>}
          onConfirm={(reason) => setSt.mutateAsync({ id: row.original.id, status: row.original.status === 'active' ? 'disabled' : 'active', reason })} />
        <ConfirmReason title="Revocar código" description="Definitivo: un código revocado no puede volver a activarse." destructive loading={setSt.isPending}
          trigger={<Button size="sm" variant="ghost" aria-label="Revocar"><Ban /></Button>}
          onConfirm={(reason) => setSt.mutateAsync({ id: row.original.id, status: 'revoked', reason })} />
      </div>
    ) } as ColumnDef<CodeRow, unknown>] : []),
  ];

  const rcolumns: ColumnDef<RedRow, unknown>[] = [
    { id: 'when', header: 'Fecha', cell: ({ row }) => fmtDate(row.original.created_at) },
    { id: 'code', header: 'Código', cell: ({ row }) => <span className="font-mono text-xs">…{row.original.code_hint}</span> },
    { id: 'who', header: 'Personaje', cell: ({ row }) => <span>{row.original.character_name ?? '—'}<br /><span className="font-mono text-[11px] text-muted-foreground">{row.original.identifier.slice(0, 12)}…</span></span> },
    { id: 'reward', header: 'Recompensa', cell: ({ row }) => <span className="text-sm">{rewardText(row.original.reward)}</span> },
    { id: 'status', header: 'Estado', cell: ({ row }) => <div><OpStatus status={row.original.status} />{row.original.error && <p className="mt-1 max-w-xs text-xs text-muted-foreground">{row.original.error}</p>}</div> },
    ...(manage ? [{ id: 'resolve', header: '', cell: ({ row }: { row: { original: RedRow } }) => row.original.status !== 'uncertain' ? null : (
      <div className="flex gap-1">
        <ConfirmReason title="Confirmar entrega" description="Verificaste en el juego que el personaje recibió la recompensa." loading={resolve.isPending}
          trigger={<Button size="sm" variant="outline">Recibió</Button>} onConfirm={(reason) => resolve.mutateAsync({ id: row.original.id, outcome: 'completed', reason })} />
        <ConfirmReason title="Marcar como no entregado" description="Se devuelve el uso al código para que pueda canjearse de nuevo." destructive loading={resolve.isPending}
          trigger={<Button size="sm" variant="ghost"><Trash2 /> No recibió</Button>} onConfirm={(reason) => resolve.mutateAsync({ id: row.original.id, outcome: 'failed', reason })} />
      </div>
    ) } as ColumnDef<RedRow, unknown>] : []),
  ];

  return (
    <>
      <PageHeader title="Códigos VIP" description="Los jugadores los canjean dentro del juego con /canjear CODIGO. La validación y la reserva del uso ocurren en el servidor; la entrega la confirma FiveM."
        actions={manage ? <GenerateDialog onGenerated={setFresh} /> : null} />
      {fresh && <NewCodes codes={fresh} onClose={() => setFresh(null)} />}
      <Tabs defaultValue="codes">
        <TabsList><TabsTrigger value="codes">Códigos</TabsTrigger><TabsTrigger value="redemptions">Canjes</TabsTrigger></TabsList>
        <TabsContent value="codes">
          <DataTable columns={columns} rows={codes.data?.items} total={codes.data?.total} loading={codes.isLoading} error={codes.error} table={table} rowKey={(r) => String(r.id)}
            searchPlaceholder="Últimos 4 caracteres, nota o categoría…" emptyTitle="Sin códigos"
            toolbar={<>
              <NativeSelect aria-label="Estado" className="w-40" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Todos</option><option value="active">Activos</option><option value="disabled">Desactivados</option><option value="revoked">Revocados</option><option value="expired">Expirados</option><option value="exhausted">Agotados</option>
              </NativeSelect>
              <NativeSelect aria-label="Categoría" className="w-40" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Todas las categorías</option>{codes.data?.categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </NativeSelect>
            </>} />
        </TabsContent>
        <TabsContent value="redemptions">
          <DataTable columns={rcolumns} rows={reds.data?.items} total={reds.data?.total} loading={reds.isLoading} error={reds.error} table={rtable} rowKey={(r) => r.id}
            searchPlaceholder="Personaje o código…" emptyTitle="Sin canjes"
            toolbar={<NativeSelect aria-label="Estado" className="w-44" value={rstatus} onChange={(e) => setRstatus(e.target.value)}>
              <option value="">Todos</option><option value="completed">Completados</option><option value="reserved">Entregando</option><option value="failed">Fallidos</option><option value="uncertain">Por revisar</option>
            </NativeSelect>} />
        </TabsContent>
      </Tabs>
    </>
  );
}
