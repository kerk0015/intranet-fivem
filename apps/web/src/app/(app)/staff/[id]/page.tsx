'use client';
import { ArrowDown, ArrowUp, Ban, KeyRound, Pause, Play, TriangleAlert } from 'lucide-react';
import { use, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmReason } from '@/components/confirm';
import { EmptyState, KeyValue, Mono, PageHeader, QueryState, Section, StatCard } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Avatar, ProgressBar, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { fmtDate, fmtDay, fmtDuration, GRADE_LABEL } from '@/lib/format';
import { useAction, useApi, useCan, useMe } from '@/lib/hooks';

interface Expediente {
  profile: { id: number; username: string; displayName: string; avatarUrl: string | null; discordId: string | null; status: string; grade: number; rawGrade: number; gradeLabel: string; bmAdminUserId: number | null; steamHex: string | null; joinedAt: string | null; lastLoginAt: string | null; supervisor: { id: number; display_name: string } | null };
  departments: { id: number; name: string; role: string; position_title: string | null }[];
  identities: { type: string; value: string; verified_method: string; verified_at: string }[] | null;
  history: { id: number; action: string; from_grade: number | null; to_grade: number | null; detail: string | null; reason: string; created_at: string; actor: string }[];
  promotions: unknown[]; demotions: unknown[];
  evaluations: { id: number; period_label: string; score_attitude: number; score_knowledge: number; score_activity: number; score_communication: number; comments: string | null; created_at: string; evaluator: string }[] | null;
  notes: { id: number; kind: string; body: string; min_grade: number; created_at: string; author: string }[] | null;
  leaves: { id: number; type: string; starts_on: string; ends_on: string; reason: string; status: string }[];
  objectives: { id: number; title: string; metric: string; target_value: number; progress: number; completed: boolean; period_start: string; period_end: string }[];
  duty: { onDuty: boolean; seconds: { day: number; week: number; month: number }; sources: string[] };
  tickets: { claimed: number; closed: number } | null; points: { points: number; ticketsClosed: number | null } | null; sanctionsApplied: number | null; canManage: boolean;
}

const ACTION_LABEL: Record<string, string> = { onboard: 'Incorporación', promote: 'Ascenso', demote: 'Descenso', dismiss: 'Destitución', suspend: 'Suspensión', unsuspend: 'Fin de suspensión', warn: 'Advertencia', department: 'Departamento', supervisor: 'Supervisor', permissions: 'Permisos', reset_access: 'Restablecer acceso', reinstate: 'Reincorporación' };
const LEAVE_LABEL: Record<string, string> = { vacation: 'Vacaciones', personal: 'Personal', medical: 'Médica', other: 'Otra' };

function GradeAction({ id, kind, current, myGrade }: { id: number; kind: 'promote' | 'demote'; current: number; myGrade: number }) {
  const options = [30, 50, 80, 90, 100].filter((g) => (kind === 'promote' ? g > current && (g < myGrade || myGrade === 100) : g < current));
  const [grade, setGrade] = useState(options[0] ?? 0);
  const m = useAction<{ newGrade: number; reason: string }, { status: string }>({ path: `/staff/${id}/${kind}`, invalidate: [['staff']], success: (r) => r.status === 'pending_approval' ? 'Solicitud enviada: requiere aprobación de otro CEO' : 'Rango actualizado' });
  if (!options.length) return null;
  return (
    <ConfirmReason title={kind === 'promote' ? 'Ascender' : 'Descender'} description="Se aplicarán las reglas de jerarquía y quedará en el historial y la auditoría." loading={m.isPending}
      trigger={<Button variant="outline" size="sm">{kind === 'promote' ? <ArrowUp /> : <ArrowDown />}{kind === 'promote' ? 'Ascender' : 'Descender'}</Button>}
      onConfirm={(reason) => m.mutateAsync({ newGrade: grade, reason })}>
      <Field label="Nuevo rango"><NativeSelect value={grade} onChange={(e) => setGrade(Number(e.target.value))}>{options.map((g) => <option key={g} value={g}>{GRADE_LABEL[g]}</option>)}</NativeSelect></Field>
    </ConfirmReason>
  );
}

function SuspendAction({ id }: { id: number }) {
  const [until, setUntil] = useState('');
  const m = useAction<{ suspendedUntil?: string; reason: string }>({ path: `/staff/${id}/suspend`, invalidate: [['staff']], success: 'Miembro suspendido. Sus sesiones fueron cerradas.' });
  return (
    <ConfirmReason title="Suspender temporalmente" description="Se revocarán inmediatamente todas sus sesiones." destructive loading={m.isPending} trigger={<Button variant="outline" size="sm"><Pause /> Suspender</Button>}
      onConfirm={(reason) => m.mutateAsync({ reason, ...(until ? { suspendedUntil: new Date(until).toISOString() } : {}) })}>
      <Field label="Hasta (vacío = indefinida)"><Input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} /></Field>
    </ConfirmReason>
  );
}

function ResetAccess({ id }: { id: number }) {
  const [link, setLink] = useState<string | null>(null);
  const [mfa, setMfa] = useState(false);
  const m = useAction<{ reason: string; resetMfa: boolean }, { resetLink: string }>({ path: `/staff/${id}/reset-access`, invalidate: [['staff']], onSuccess: (r) => setLink(r.resetLink) });
  return (
    <>
      <ConfirmReason title="Restablecer acceso" description="Desbloquea la cuenta, cierra todas sus sesiones y genera un enlace de recuperación de un solo uso (1 h)." loading={m.isPending}
        trigger={<Button variant="outline" size="sm"><KeyRound /> Restablecer acceso</Button>} onConfirm={(reason) => m.mutateAsync({ reason, resetMfa: mfa })}>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mfa} onChange={(e) => setMfa(e.target.checked)} /> Reiniciar también la verificación en dos pasos</label>
      </ConfirmReason>
      {link && (
        <div className="mt-3 w-full rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
          Enlace de recuperación (se muestra una vez, compártelo por un canal privado): <span className="select-all break-all font-mono">{link}</span>
          <Button size="sm" variant="ghost" onClick={() => { void navigator.clipboard.writeText(link); toast.success('Copiado'); }}>Copiar</Button>
        </div>
      )}
    </>
  );
}

function EvaluationForm({ id }: { id: number }) {
  const [v, setV] = useState({ periodLabel: '', attitude: 3, knowledge: 3, activity: 3, communication: 3, comments: '' });
  const m = useAction<typeof v>({ path: `/staff/${id}/evaluations`, invalidate: [['staff', id]], success: 'Evaluación registrada', onSuccess: () => setV({ ...v, periodLabel: '', comments: '' }) });
  const score = (k: 'attitude' | 'knowledge' | 'activity' | 'communication', l: string) => (
    <Field label={l}><NativeSelect value={v[k]} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</NativeSelect></Field>
  );
  return (
    <div className="grid gap-3">
      <Field label="Periodo"><Input value={v.periodLabel} onChange={(e) => setV({ ...v, periodLabel: e.target.value })} placeholder="p. ej. Noviembre 2026" /></Field>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{score('attitude', 'Actitud')}{score('knowledge', 'Conocimiento')}{score('activity', 'Actividad')}{score('communication', 'Comunicación')}</div>
      <Field label="Comentarios"><Textarea value={v.comments} onChange={(e) => setV({ ...v, comments: e.target.value })} /></Field>
      <Button className="w-fit" loading={m.isPending} disabled={v.periodLabel.trim().length < 3} onClick={() => m.mutate({ ...v, comments: v.comments || '' })}>Registrar evaluación</Button>
    </div>
  );
}

export default function StaffDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number(use(params).id);
  const can = useCan();
  const me = useMe();
  const q = useApi<Expediente>(['staff', id], `/staff/${id}`);
  const depts = useApi<{ id: number; name: string }[]>(['departments'], can('departments.view') ? '/departments' : null);
  const staffList = useApi<{ items: { id: number; displayName: string; grade: number }[] }>(['staff'], '/staff');
  const perms = useApi<{ permission_key: string; effect: 'allow' | 'deny' }[]>(['staff', id, 'perms'], can('ranks.view') ? `/staff/${id}/permissions` : null);
  const [note, setNote] = useState('');
  const [noteGrade, setNoteGrade] = useState(80);
  const [leave, setLeave] = useState({ type: 'personal', startsOn: '', endsOn: '', reason: '' });
  const [obj, setObj] = useState({ title: '', metric: 'duty_hours', targetValue: 10, periodStart: '', periodEnd: '' });
  const [dept, setDept] = useState({ departmentId: 0, role: 'member' });
  const [supervisor, setSupervisor] = useState(0);
  const [override, setOverride] = useState({ permission: '', effect: 'allow' as 'allow' | 'deny' });
  const inv = [['staff', id], ['staff']];
  const dismiss = useAction<{ reason: string }>({ path: `/staff/${id}/dismiss`, invalidate: inv, success: (r) => (r as { status?: string })?.status === 'pending_approval' ? 'Requiere aprobación de otro CEO' : 'Miembro destituido. Acceso revocado inmediatamente.' });
  const unsuspend = useAction<{ reason: string }>({ path: `/staff/${id}/unsuspend`, invalidate: inv, success: 'Suspensión levantada' });
  const warn = useAction<{ reason: string }>({ path: `/staff/${id}/warn`, invalidate: inv, success: 'Advertencia interna registrada' });
  const addNote = useAction<{ body: string; minGrade: number }>({ path: `/staff/${id}/notes`, invalidate: inv, success: 'Observación guardada', onSuccess: () => setNote('') });
  const addLeave = useAction<typeof leave>({ path: `/staff/${id}/leaves`, invalidate: inv, success: 'Licencia registrada' });
  const reviewLeave = useAction<{ leaveId: number; status: string }>({ method: 'PATCH', path: (b) => `/staff/leaves/${b.leaveId}`, invalidate: inv, success: 'Licencia actualizada' });
  const addObj = useAction<typeof obj>({ path: `/staff/${id}/objectives`, invalidate: inv, success: 'Objetivo asignado' });
  const setDeptM = useAction<Record<string, unknown>>({ path: `/staff/${id}/departments`, invalidate: inv, success: 'Departamentos actualizados' });
  const setSup = useAction<Record<string, unknown>>({ path: `/staff/${id}/supervisor`, invalidate: inv, success: 'Supervisor asignado' });
  const savePerms = useAction<Record<string, unknown>>({ method: 'PUT', path: `/staff/${id}/permissions`, invalidate: [['staff', id, 'perms']], success: 'Permisos actualizados' });
  const myGrade = me.data?.user.grade ?? 0;

  return (
    <QueryState query={q}>
      {(e) => {
        const p = e.profile;
        const manage = e.canManage;
        return (
          <>
            <PageHeader title={p.displayName} description={`@${p.username} · expediente interno`}
              actions={manage && (
                <>
                  {p.status === 'active' && <><GradeAction id={id} kind="promote" current={p.grade} myGrade={myGrade} /><GradeAction id={id} kind="demote" current={p.grade} myGrade={myGrade} /></>}
                  <ConfirmReason title="Advertencia interna" description="Se notificará al miembro y quedará en su expediente." loading={warn.isPending} trigger={<Button variant="outline" size="sm"><TriangleAlert /> Advertir</Button>} onConfirm={(reason) => warn.mutateAsync({ reason })} />
                  {can('staff.dismiss') && (p.status === 'suspended'
                    ? <ConfirmReason title="Levantar suspensión" description="El miembro recuperará el acceso." loading={unsuspend.isPending} trigger={<Button variant="outline" size="sm"><Play /> Reactivar</Button>} onConfirm={(reason) => unsuspend.mutateAsync({ reason })} />
                    : p.status === 'active' && <SuspendAction id={id} />)}
                  {can('staff.dismiss') && p.status !== 'revoked' && <ConfirmReason title="Destituir" description="Revoca inmediatamente el acceso a la intranet y cierra todas sus sesiones. Si la escritura en FiveM está habilitada, también desactiva bm_admin_users." destructive confirmLabel="Destituir" loading={dismiss.isPending} trigger={<Button variant="destructive" size="sm"><Ban /> Destituir</Button>} onConfirm={(reason) => dismiss.mutateAsync({ reason })} />}
                  {can('users.manage') && <ResetAccess id={id} />}
                </>
              )}>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Avatar src={p.avatarUrl} name={p.displayName} className="size-12" />
                <Badge variant="violet">{p.gradeLabel}</Badge>
                {p.status === 'active' ? <Badge variant="success">Activo</Badge> : p.status === 'suspended' ? <Badge variant="warning">Suspendido</Badge> : <Badge variant="destructive">Destituido</Badge>}
                {e.duty.onDuty && <Badge variant="violet">En servicio</Badge>}
              </div>
            </PageHeader>
            <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <StatCard label="Horas hoy" value={Math.round(e.duty.seconds.day / 360) / 10} hint={fmtDuration(e.duty.seconds.day)} />
              <StatCard label="Horas 7 días" value={Math.round(e.duty.seconds.week / 360) / 10} hint={fmtDuration(e.duty.seconds.week)} />
              <StatCard label="Horas 30 días" value={Math.round(e.duty.seconds.month / 360) / 10} hint={e.duty.sources.length ? `Fuentes: ${e.duty.sources.join(', ')}` : 'Sin registros'} />
              <StatCard label="Tickets atendidos" value={e.tickets?.closed ?? null} hint={e.tickets ? `${e.tickets.claimed} reclamados` : undefined} unavailable="Requiere Discord vinculado" />
              <StatCard label="Puntos" value={e.points?.points ?? null} unavailable="Sin registros de puntos" />
              <StatCard label="Sanciones aplicadas" value={e.sanctionsApplied} unavailable="Sin identificadores vinculados" />
            </div>
            <Tabs defaultValue="resumen">
              <TabsList>
                <TabsTrigger value="resumen">Resumen</TabsTrigger>
                <TabsTrigger value="historial">Historial</TabsTrigger>
                {e.evaluations && <TabsTrigger value="evaluaciones">Evaluaciones</TabsTrigger>}
                {e.notes && <TabsTrigger value="observaciones">Observaciones</TabsTrigger>}
                <TabsTrigger value="licencias">Licencias</TabsTrigger>
                <TabsTrigger value="objetivos">Objetivos</TabsTrigger>
                {manage && can('ranks.view') && <TabsTrigger value="permisos">Permisos</TabsTrigger>}
              </TabsList>
              <TabsContent value="resumen">
                <div className="grid gap-4 lg:grid-cols-2">
                  <Section title="Datos">
                    <KeyValue items={[
                      ['Rango', `${p.gradeLabel}${p.rawGrade !== p.grade ? ` (grado ${p.rawGrade} en bm_admin_users)` : ''}`], ['Origen del rango', p.bmAdminUserId ? `bm_admin_users #${p.bmAdminUserId}` : 'Intranet'],
                      ['Discord ID', p.discordId ? <Mono key="d">{p.discordId}</Mono> : '—'], ['Steam (hex)', p.steamHex ? <Mono key="s">{p.steamHex}</Mono> : '—'],
                      ['Supervisor', p.supervisor?.display_name ?? '—'], ['Incorporación', fmtDay(p.joinedAt)], ['Último acceso', fmtDate(p.lastLoginAt)],
                    ]} />
                  </Section>
                  <Section title="Departamentos">
                    {e.departments.length === 0 ? <p className="text-sm text-muted-foreground">Sin departamentos.</p> : <ul className="mb-3 grid gap-1 text-sm">{e.departments.map((d) => (
                      <li key={d.id} className="flex items-center justify-between"><span>{d.name} {d.role === 'lead' && <Badge variant="violet">Responsable</Badge>}</span>
                        {manage && <ConfirmReason title={`Retirar de ${d.name}`} description="Se actualizará el expediente." trigger={<Button size="sm" variant="ghost">Retirar</Button>} onConfirm={(reason) => setDeptM.mutateAsync({ departmentId: d.id, remove: true, reason })} />}
                      </li>))}</ul>}
                    {manage && depts.data && (
                      <div className="grid gap-2 border-t border-border pt-3">
                        <div className="grid grid-cols-2 gap-2">
                          <NativeSelect aria-label="Departamento" value={dept.departmentId} onChange={(ev) => setDept({ ...dept, departmentId: Number(ev.target.value) })}><option value={0}>Departamento…</option>{depts.data.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</NativeSelect>
                          <NativeSelect aria-label="Rol" value={dept.role} onChange={(ev) => setDept({ ...dept, role: ev.target.value })}><option value="member">Miembro</option><option value="lead">Responsable</option></NativeSelect>
                        </div>
                        <ConfirmReason title="Asignar departamento" description="Se registrará en el historial." trigger={<Button size="sm" variant="outline" className="w-fit" disabled={!dept.departmentId}>Asignar</Button>} onConfirm={(reason) => setDeptM.mutateAsync({ ...dept, positionTitle: null, reason })} />
                        <div className="mt-2 grid grid-cols-[1fr_auto] gap-2">
                          <NativeSelect aria-label="Supervisor" value={supervisor} onChange={(ev) => setSupervisor(Number(ev.target.value))}><option value={0}>Supervisor…</option>{staffList.data?.items.filter((s) => s.grade > p.grade && s.id !== id).map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}</NativeSelect>
                          <ConfirmReason title="Asignar supervisor" description="El supervisor debe tener mayor rango." trigger={<Button size="sm" variant="outline" disabled={!supervisor}>Asignar supervisor</Button>} onConfirm={(reason) => setSup.mutateAsync({ supervisorId: supervisor, reason })} />
                        </div>
                      </div>
                    )}
                  </Section>
                  {e.identities && (
                    <Section title="Identidades vinculadas" className="lg:col-span-2">
                      {e.identities.length === 0 ? <p className="text-sm text-muted-foreground">Sin identidades vinculadas.</p> : <ul className="grid gap-1 text-sm">{e.identities.map((i) => <li key={`${i.type}${i.value}`}><Badge variant="outline">{i.type}</Badge> <Mono>{i.value}</Mono> <span className="text-xs text-muted-foreground">· {i.verified_method} · {fmtDate(i.verified_at)}</span></li>)}</ul>}
                    </Section>
                  )}
                </div>
              </TabsContent>
              <TabsContent value="historial">
                <Section title="Historial (ascensos, descensos y cambios)">
                  {e.history.length === 0 ? <EmptyState title="Sin historial" /> : (
                    <ol className="relative grid gap-4 border-l border-border pl-5">{e.history.map((h) => (
                      <li key={h.id} className="relative">
                        <span className="absolute -left-[25px] top-1.5 size-2.5 rounded-full bg-primary ring-4 ring-background" />
                        <p className="text-sm"><Badge variant={h.action === 'promote' ? 'success' : h.action === 'demote' || h.action === 'dismiss' ? 'destructive' : 'secondary'}>{ACTION_LABEL[h.action] ?? h.action}</Badge>
                          {h.to_grade !== null && <span className="ml-2 text-xs">{h.from_grade !== null ? `${GRADE_LABEL[h.from_grade] ?? h.from_grade} → ` : ''}{GRADE_LABEL[h.to_grade] ?? h.to_grade}</span>}</p>
                        <p className="mt-1 text-sm">{h.reason}</p>
                        {h.detail && <p className="text-xs text-muted-foreground">{h.detail}</p>}
                        <p className="text-xs text-muted-foreground">{h.actor} · {fmtDate(h.created_at)}</p>
                      </li>
                    ))}</ol>
                  )}
                </Section>
              </TabsContent>
              <TabsContent value="evaluaciones">
                <div className="grid gap-4 lg:grid-cols-2">
                  <Section title="Evaluaciones">
                    {!e.evaluations?.length ? <EmptyState title="Sin evaluaciones" /> : <ul className="grid gap-3">{e.evaluations.map((ev) => {
                      const avg = (ev.score_attitude + ev.score_knowledge + ev.score_activity + ev.score_communication) / 4;
                      return <li key={ev.id} className="rounded-lg border border-border p-3 text-sm"><div className="flex justify-between"><span className="font-medium">{ev.period_label}</span><Badge variant="violet">{avg.toFixed(2)} / 5</Badge></div>
                        <p className="mt-1 text-xs text-muted-foreground">Actitud {ev.score_attitude} · Conocimiento {ev.score_knowledge} · Actividad {ev.score_activity} · Comunicación {ev.score_communication}</p>
                        {ev.comments && <p className="mt-1">{ev.comments}</p>}<p className="mt-1 text-xs text-muted-foreground">{ev.evaluator} · {fmtDate(ev.created_at)}</p></li>;
                    })}</ul>}
                  </Section>
                  {manage && can('staff.evaluate') && <Section title="Nueva evaluación"><EvaluationForm id={id} /></Section>}
                </div>
              </TabsContent>
              <TabsContent value="observaciones">
                <div className="grid gap-4 lg:grid-cols-2">
                  <Section title="Observaciones autorizadas" description="Visibles según el grado mínimo de cada nota. La consulta queda auditada.">
                    {!e.notes?.length ? <EmptyState title="Sin observaciones" /> : <ul className="grid gap-2">{e.notes.map((n) => <li key={n.id} className="rounded-lg border border-border p-3 text-sm">{n.kind === 'warning' && <Badge variant="warning" className="mb-1">Advertencia</Badge>}<p className="whitespace-pre-wrap">{n.body}</p><p className="mt-1 text-xs text-muted-foreground">{n.author} · {fmtDate(n.created_at)} · visible desde {GRADE_LABEL[n.min_grade]}</p></li>)}</ul>}
                  </Section>
                  <Section title="Nueva observación">
                    <div className="grid gap-3">
                      <Textarea value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="Observación interna…" />
                      <Field label="Visible desde"><NativeSelect value={noteGrade} onChange={(ev) => setNoteGrade(Number(ev.target.value))}>{[30, 50, 80, 90, 100].filter((g) => g <= myGrade).map((g) => <option key={g} value={g}>{GRADE_LABEL[g]}</option>)}</NativeSelect></Field>
                      <Button className="w-fit" loading={addNote.isPending} disabled={note.trim().length < 3} onClick={() => addNote.mutate({ body: note, minGrade: noteGrade })}>Guardar</Button>
                    </div>
                  </Section>
                </div>
              </TabsContent>
              <TabsContent value="licencias">
                <div className="grid gap-4 lg:grid-cols-2">
                  <Section title="Licencias y ausencias">
                    {e.leaves.length === 0 ? <EmptyState title="Sin licencias" /> : <ul className="divide-y divide-border text-sm">{e.leaves.map((l) => (
                      <li key={l.id} className="flex flex-wrap items-center gap-2 py-2"><Badge variant="outline">{LEAVE_LABEL[l.type]}</Badge><span>{fmtDay(l.starts_on)} → {fmtDay(l.ends_on)}</span><span className="flex-1 truncate text-xs text-muted-foreground">{l.reason}</span>
                        <Badge variant={l.status === 'approved' ? 'success' : l.status === 'pending' ? 'warning' : 'secondary'}>{l.status === 'approved' ? 'Aprobada' : l.status === 'pending' ? 'Pendiente' : l.status === 'rejected' ? 'Rechazada' : 'Cancelada'}</Badge>
                        {l.status === 'pending' && can('staff.leaves') && me.data?.user.id !== id && <><Button size="sm" variant="ghost" onClick={() => reviewLeave.mutate({ leaveId: l.id, status: 'approved' })}>Aprobar</Button><Button size="sm" variant="ghost" onClick={() => reviewLeave.mutate({ leaveId: l.id, status: 'rejected' })}>Rechazar</Button></>}
                      </li>))}</ul>}
                  </Section>
                  {(me.data?.user.id === id || can('staff.leaves')) && (
                    <Section title={me.data?.user.id === id ? 'Solicitar licencia' : 'Registrar licencia'}>
                      <div className="grid gap-3">
                        <NativeSelect aria-label="Tipo" value={leave.type} onChange={(ev) => setLeave({ ...leave, type: ev.target.value })}>{Object.entries(LEAVE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect>
                        <div className="grid grid-cols-2 gap-2"><Field label="Desde"><Input type="date" value={leave.startsOn} onChange={(ev) => setLeave({ ...leave, startsOn: ev.target.value })} /></Field><Field label="Hasta"><Input type="date" value={leave.endsOn} onChange={(ev) => setLeave({ ...leave, endsOn: ev.target.value })} /></Field></div>
                        <Field label="Motivo"><Textarea value={leave.reason} onChange={(ev) => setLeave({ ...leave, reason: ev.target.value })} /></Field>
                        <Button className="w-fit" loading={addLeave.isPending} disabled={!leave.startsOn || !leave.endsOn || leave.reason.trim().length < 5} onClick={() => addLeave.mutate(leave)}>Guardar</Button>
                      </div>
                    </Section>
                  )}
                </div>
              </TabsContent>
              <TabsContent value="objetivos">
                <div className="grid gap-4 lg:grid-cols-2">
                  <Section title="Objetivos y cumplimiento" description="Horas calculadas desde las bitácoras (sin solapamientos); tickets desde la tabla tickets.">
                    {e.objectives.length === 0 ? <EmptyState title="Sin objetivos" /> : <ul className="grid gap-3">{e.objectives.map((o) => (
                      <li key={o.id} className="grid gap-1.5 text-sm"><div className="flex justify-between"><span className="font-medium">{o.title}</span><span className="tabular-nums">{o.progress} / {o.target_value} {o.metric === 'duty_hours' ? 'h' : ''}</span></div>
                        <ProgressBar value={o.progress} max={o.target_value} label={o.title} indicatorClassName={o.completed ? 'bg-success' : 'bg-primary'} />
                        <span className="text-xs text-muted-foreground">{fmtDay(o.period_start)} → {fmtDay(o.period_end)} {o.completed && '· Cumplido'}</span></li>))}</ul>}
                  </Section>
                  {manage && can('staff.evaluate') && (
                    <Section title="Asignar objetivo">
                      <div className="grid gap-3">
                        <Field label="Título"><Input value={obj.title} onChange={(ev) => setObj({ ...obj, title: ev.target.value })} /></Field>
                        <div className="grid grid-cols-2 gap-2">
                          <Field label="Métrica"><NativeSelect value={obj.metric} onChange={(ev) => setObj({ ...obj, metric: ev.target.value })}><option value="duty_hours">Horas de servicio</option><option value="tickets_closed">Tickets cerrados</option><option value="custom">Personalizado</option></NativeSelect></Field>
                          <Field label="Meta"><Input type="number" min={1} value={obj.targetValue} onChange={(ev) => setObj({ ...obj, targetValue: Number(ev.target.value) })} /></Field>
                          <Field label="Desde"><Input type="date" value={obj.periodStart} onChange={(ev) => setObj({ ...obj, periodStart: ev.target.value })} /></Field>
                          <Field label="Hasta"><Input type="date" value={obj.periodEnd} onChange={(ev) => setObj({ ...obj, periodEnd: ev.target.value })} /></Field>
                        </div>
                        <Button className="w-fit" loading={addObj.isPending} disabled={obj.title.trim().length < 3 || !obj.periodStart || !obj.periodEnd} onClick={() => addObj.mutate(obj)}>Asignar</Button>
                      </div>
                    </Section>
                  )}
                </div>
              </TabsContent>
              <TabsContent value="permisos">
                <Section title="Permisos individuales" description="Ajustes sobre los permisos del rango. Nadie puede conceder permisos que no posee ni permisos exclusivos del CEO.">
                  <QueryState query={perms}>
                    {(list) => (
                      <div className="grid gap-3">
                        {list.length === 0 ? <p className="text-sm text-muted-foreground">Sin ajustes: usa los permisos de su rango.</p> : <ul className="flex flex-wrap gap-1.5">{list.map((o) => (
                          <li key={o.permission_key}><Badge variant={o.effect === 'allow' ? 'success' : 'destructive'}>{o.effect === 'allow' ? '+' : '−'} {o.permission_key}</Badge></li>))}</ul>}
                        <div className="flex flex-wrap items-end gap-2">
                          <Field label="Permiso"><NativeSelect value={override.permission} onChange={(ev) => setOverride({ ...override, permission: ev.target.value })} className="w-64"><option value="">Selecciona…</option>{me.data?.permissions.map((x) => <option key={x} value={x}>{x}</option>)}</NativeSelect></Field>
                          <Field label="Efecto"><NativeSelect value={override.effect} onChange={(ev) => setOverride({ ...override, effect: ev.target.value as 'allow' | 'deny' })} className="w-32"><option value="allow">Conceder</option><option value="deny">Denegar</option></NativeSelect></Field>
                          <ConfirmReason title="Modificar permisos" description="Se reemplazará el conjunto de ajustes individuales." loading={savePerms.isPending} trigger={<Button variant="outline" disabled={!override.permission}>Añadir ajuste</Button>}
                            onConfirm={(reason) => savePerms.mutateAsync({ overrides: [...list.filter((o) => o.permission_key !== override.permission).map((o) => ({ permission: o.permission_key, effect: o.effect })), override], reason })} />
                          {list.length > 0 && <ConfirmReason title="Quitar todos los ajustes" description="Volverá a los permisos de su rango." destructive trigger={<Button variant="ghost">Restablecer</Button>} onConfirm={(reason) => savePerms.mutateAsync({ overrides: [], reason })} />}
                        </div>
                      </div>
                    )}
                  </QueryState>
                </Section>
              </TabsContent>
            </Tabs>
          </>
        );
      }}
    </QueryState>
  );
}
