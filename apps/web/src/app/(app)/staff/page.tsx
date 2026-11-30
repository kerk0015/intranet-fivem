'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import type { ColumnDef } from '@tanstack/react-table';
import { UserPlus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { PageHeader } from '@/components/common';
import { DataTable } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Avatar, Switch } from '@/components/ui/misc';
import { fmtDate, fmtRelative, GRADE_LABEL } from '@/lib/format';
import { useAction, useApi, useCan, useMe } from '@/lib/hooks';

interface StaffRow {
  id: number; username: string; displayName: string; avatarUrl: string | null; discordId: string | null; status: string; grade: number; rawGrade: number; gradeLabel: string;
  bmAdminUserId: number | null; bmActive: boolean | null; steamHex: string | null; joinedAt: string | null; lastLoginAt: string | null;
  departments: { name: string; role: string }[]; onDuty: boolean; inGame: boolean | null;
}

const onboardSchema = z.object({
  username: z.string().trim().min(3).max(32).regex(/^[a-zA-Z0-9_.-]+$/, 'Solo letras, números, punto, guion y guion bajo'),
  displayName: z.string().trim().min(2).max(64),
  grade: z.coerce.number(),
  bmAdminUserId: z.string().optional(),
  discordId: z.string().trim().optional(),
  departmentId: z.string().optional(),
  passwordLogin: z.boolean(),
  reason: z.string().trim().min(5, 'Mínimo 5 caracteres'),
});
type OnboardForm = z.input<typeof onboardSchema>;

function OnboardDialog({ onClose }: { onClose: () => void }) {
  const me = useMe();
  const depts = useApi<{ id: number; name: string }[]>(['departments'], '/departments');
  const unlinked = useApi<{ id: number; discord_id: string; discord_name: string | null; grade: number; gradeLabel: string; active: number; nonCanonical: boolean }[]>(['staff', 'unlinked'], '/staff/admin-accounts/unlinked');
  const [result, setResult] = useState<{ temporaryPassword: string | null; note: string } | null>(null);
  const form = useForm<OnboardForm>({ resolver: zodResolver(onboardSchema), defaultValues: { username: '', displayName: '', grade: 30, passwordLogin: true, reason: '' } });
  const create = useAction<Record<string, unknown>, { id: number; temporaryPassword: string | null; note: string }>({ path: '/staff', invalidate: [['staff']], success: 'Miembro incorporado', onSuccess: setResult });
  const myGrade = me.data?.user.grade ?? 0;
  const submit = form.handleSubmit((v) => create.mutate({
    username: v.username, displayName: v.displayName, grade: Number(v.grade), reason: v.reason, passwordLogin: v.passwordLogin,
    bmAdminUserId: v.bmAdminUserId ? Number(v.bmAdminUserId) : null, discordId: v.discordId || null, departmentId: v.departmentId ? Number(v.departmentId) : null,
  }));
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title="Incorporar Staff" description="Crea una cuenta interna pre-autorizada. No existe registro público.">
        {result ? (
          <div className="grid gap-3 text-sm">
            {result.temporaryPassword && <div className="rounded-lg border border-warning/40 bg-warning/10 p-3"><p className="text-xs">Contraseña temporal (se muestra una sola vez):</p><p className="mt-1 select-all font-mono text-base">{result.temporaryPassword}</p></div>}
            <p className="text-muted-foreground">{result.note}</p>
            <Button onClick={onClose}>Cerrar</Button>
          </div>
        ) : (
          <form onSubmit={submit} className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Usuario" error={form.formState.errors.username?.message}><Input {...form.register('username')} autoComplete="off" /></Field>
              <Field label="Nombre visible" error={form.formState.errors.displayName?.message}><Input {...form.register('displayName')} /></Field>
            </div>
            <Field label="Cuenta administrativa del juego (bm_admin_users)" hint="Si se vincula, el grado proviene de bm_admin_users y la verificación de Discord se valida contra ella.">
              <NativeSelect {...form.register('bmAdminUserId')}>
                <option value="">Sin vincular (grado gestionado en la intranet)</option>
                {unlinked.data?.map((u) => <option key={u.id} value={u.id} disabled={!u.active}>{u.discord_name ?? u.discord_id} · grado {u.grade}{u.nonCanonical ? ` (≈ ${u.gradeLabel})` : ''}{u.active ? '' : ' · inactiva'}</option>)}
              </NativeSelect>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Grado (si no está vinculada)">
                <NativeSelect {...form.register('grade')}>{[30, 50, 80, 90, 100].filter((g) => g < myGrade).map((g) => <option key={g} value={g}>{GRADE_LABEL[g]} ({g})</option>)}</NativeSelect>
              </Field>
              <Field label="Departamento"><NativeSelect {...form.register('departmentId')}><option value="">Ninguno</option>{depts.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</NativeSelect></Field>
            </div>
            <Field label="Discord ID (opcional)"><Input {...form.register('discordId')} inputMode="numeric" /></Field>
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.watch('passwordLogin')} onCheckedChange={(c) => form.setValue('passwordLogin', c)} /> Permitir acceso con usuario y contraseña</label>
            <Field label="Motivo de la incorporación" error={form.formState.errors.reason?.message}><Textarea {...form.register('reason')} /></Field>
            <Button type="submit" loading={create.isPending}>Incorporar</Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function StaffPage() {
  const router = useRouter();
  const can = useCan();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState('active');
  const q = useApi<{ items: StaffRow[]; liveAvailable: boolean }>(['staff'], '/staff');
  const rows = useMemo(() => (q.data?.items ?? []).filter((s) => (!status || s.status === status) && (!filter || `${s.displayName} ${s.username}`.toLowerCase().includes(filter.toLowerCase()))).sort((a, b) => b.grade - a.grade), [q.data, filter, status]);
  const columns: ColumnDef<StaffRow, unknown>[] = [
    { id: 'name', header: 'Miembro', cell: ({ row }) => <div className="flex items-center gap-2.5"><Avatar src={row.original.avatarUrl} name={row.original.displayName} /><div><p className="font-medium">{row.original.displayName}</p><p className="text-xs text-muted-foreground">@{row.original.username}</p></div></div> },
    { id: 'grade', header: 'Rango', cell: ({ row }) => <div className="flex items-center gap-1"><Badge variant="violet">{row.original.gradeLabel}</Badge>{row.original.rawGrade !== row.original.grade && row.original.grade > 0 && <Badge variant="warning" title="Grado no canónico en bm_admin_users">grado {row.original.rawGrade}</Badge>}</div> },
    { id: 'dept', header: 'Departamentos', cell: ({ row }) => row.original.departments.map((d) => <Badge key={d.name} variant="outline" className="mr-1">{d.name}{d.role === 'lead' ? ' · Resp.' : ''}</Badge>) },
    { id: 'status', header: 'Estado', cell: ({ row }) => <div className="flex gap-1">{row.original.status === 'active' ? <Badge variant="success">Activo</Badge> : row.original.status === 'suspended' ? <Badge variant="warning">Suspendido</Badge> : <Badge variant="destructive">Destituido</Badge>}{row.original.onDuty && <Badge variant="violet">En servicio</Badge>}{row.original.inGame && <Badge variant="outline">En el juego</Badge>}</div> },
    { id: 'source', header: 'Origen del rango', cell: ({ row }) => row.original.bmAdminUserId ? <span className="text-xs">bm_admin_users #{row.original.bmAdminUserId}{row.original.bmActive === false && ' (inactiva)'}</span> : <span className="text-xs text-muted-foreground">Intranet</span> },
    { id: 'joined', header: 'Incorporación', cell: ({ row }) => fmtDate(row.original.joinedAt, { dateStyle: 'medium' }) },
    { id: 'login', header: 'Último acceso', cell: ({ row }) => <span className="text-xs text-muted-foreground">{fmtRelative(row.original.lastLoginAt)}</span> },
  ];
  return (
    <>
      <PageHeader title="Gestión de Staff" description="Expedientes internos del equipo. Toda acción importante exige motivo, confirmación y queda auditada." actions={can('staff.manage') && can('users.manage') && <Button onClick={() => setOpen(true)}><UserPlus /> Incorporar</Button>} />
      <DataTable columns={columns} rows={rows} loading={q.isLoading} error={q.error} rowKey={(r) => String(r.id)} onRowClick={(r) => router.push(`/staff/${r.id}`)}
        toolbar={<>
          <Input aria-label="Filtrar" placeholder="Filtrar por nombre…" className="w-56" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <NativeSelect aria-label="Estado" className="w-40" value={status} onChange={(e) => setStatus(e.target.value)}><option value="active">Activos</option><option value="suspended">Suspendidos</option><option value="revoked">Destituidos</option><option value="">Todos</option></NativeSelect>
        </>} />
      {open && <OnboardDialog onClose={() => setOpen(false)} />}
    </>
  );
}
