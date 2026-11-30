'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmReason } from '@/components/confirm';
import { Mono, PageHeader, QueryState, Section, StatCard } from '@/components/common';
import { DataTable, useServerTable } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { api, ApiError, qs } from '@/lib/api';
import { fmtDate, fmtRelative } from '@/lib/format';
import { useAction, useApi, useCan } from '@/lib/hooks';

interface Overview { failedLast24h: { c: number }; lockedAccounts: { id: number; username: string; display_name: string; locked_until: string; failed_attempts: number }[]; activeSessions: { c: number }; eventsLast7d: { event: string; c: number }[]; suspiciousSources: { ip_masked: string; country: string | null; failures: number; usernames: number; last: string }[]; geoipEnabled: boolean }
interface Log { id: number; user_id: number | null; display_name: string | null; username_attempted: string | null; event: string; method: string; ip_masked: string; country: string | null; user_agent: string | null; detail: string | null; created_at: string }
interface Sess { id: string; user_id: number; display_name: string; method: string; mfa_verified: number; created_at: string; last_seen_at: string; expires_at: string; ip_masked: string; country: string | null; user_agent: string | null }
const EVENT: Record<string, string> = { login_success: 'Acceso correcto', login_failed: 'Acceso fallido', mfa_required: '2FA requerida', mfa_failed: '2FA fallida', locked: 'Bloqueo', logout: 'Cierre de sesión', session_revoked: 'Sesión revocada', password_changed: 'Contraseña cambiada', password_reset: 'Contraseña restablecida', oauth_denied: 'Discord denegado', oauth_linked: 'Discord vinculado', mfa_enabled: '2FA activada', mfa_disabled: '2FA desactivada' };
const BAD = new Set(['login_failed', 'mfa_failed', 'locked', 'oauth_denied']);

export default function SecurityPage() {
  const can = useCan();
  const overview = useApi<Overview>(['security', 'overview'], '/security/overview', { refetchInterval: 60_000 });
  const table = useServerTable();
  const [event, setEvent] = useState('');
  const logs = useApi<{ items: Log[]; total: number }>(['security', 'logs', table.state, event], `/security/connection-logs${qs({ page: table.state.page, pageSize: table.state.pageSize, q: table.state.q, event })}`);
  const sessions = useApi<Sess[]>(['security', 'sessions'], '/security/sessions');
  const revoke = useAction<{ id: string; reason: string }>({ path: (b) => `/security/sessions/${b.id}/revoke`, invalidate: [['security']], success: 'Sesión revocada' });
  const reveal = async (id: number, reason: string) => {
    try { const r = await api<{ ip: string }>(`/security/connection-logs/${id}/ip?reason=${encodeURIComponent(reason)}`); toast.info(`IP: ${r.ip}`, { description: 'Consulta registrada en auditoría.', duration: 15000 }); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : 'No disponible'); }
  };
  const logCols: ColumnDef<Log, unknown>[] = [
    { id: 'date', header: 'Fecha', cell: ({ row }) => fmtDate(row.original.created_at, { dateStyle: 'short', timeStyle: 'medium' }) },
    { id: 'user', header: 'Usuario', cell: ({ row }) => row.original.display_name ?? row.original.username_attempted ?? '—' },
    { id: 'event', header: 'Evento', cell: ({ row }) => <Badge variant={BAD.has(row.original.event) ? 'destructive' : 'secondary'}>{EVENT[row.original.event] ?? row.original.event}</Badge> },
    { id: 'method', header: 'Método', cell: ({ row }) => row.original.method === 'discord' ? 'Discord' : row.original.method === 'password' ? 'Contraseña' : 'Sistema' },
    { id: 'ip', header: 'IP', cell: ({ row }) => <span className="flex items-center gap-1"><Mono>{row.original.ip_masked}</Mono>{row.original.country && <Badge variant="outline">{row.original.country}</Badge>}</span> },
    { id: 'detail', header: 'Detalle', cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.original.detail ?? ''}</span> },
    ...(can('security.manage') && can('connections.view_sensitive') ? [{ id: 'reveal', header: '', cell: ({ row }: { row: { original: Log } }) => <ConfirmReason title="Revelar IP completa" description="Acceso restringido a seguridad. La consulta se audita con tu motivo." trigger={<Button size="sm" variant="ghost">Ver IP</Button>} onConfirm={(reason) => reveal(row.original.id, reason)} /> } as ColumnDef<Log, unknown>] : []),
  ];
  return (
    <>
      <PageHeader title="Seguridad" description="Accesos a la intranet, intentos fallidos, bloqueos, sesiones activas y alertas. Las IP se muestran enmascaradas; la retención se configura en Configuración general." />
      <QueryState query={overview}>
        {(o) => (
          <div className="mb-4 grid gap-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <StatCard label="Intentos fallidos 24 h" value={Number(o.failedLast24h.c)} tone={Number(o.failedLast24h.c) > 10 ? 'danger' : 'default'} />
              <StatCard label="Cuentas bloqueadas" value={o.lockedAccounts.length} tone={o.lockedAccounts.length ? 'warning' : 'default'} />
              <StatCard label="Sesiones activas" value={Number(o.activeSessions.c)} />
              <StatCard label="Fuentes sospechosas 24 h" value={o.suspiciousSources.length} tone={o.suspiciousSources.length ? 'danger' : 'default'} hint={o.geoipEnabled ? 'GeoIP local activo' : 'GeoIP no configurado'} />
            </div>
            {(o.suspiciousSources.length > 0 || o.lockedAccounts.length > 0) && (
              <Section title="Alertas de seguridad">
                <ul className="grid gap-1.5 text-sm">
                  {o.suspiciousSources.map((s) => <li key={s.ip_masked + s.last}><Badge variant="destructive">{s.failures} fallos</Badge> desde <Mono>{s.ip_masked}</Mono> {s.country && `(${s.country}, aproximado)`} contra {s.usernames} usuarios · último {fmtRelative(s.last)}</li>)}
                  {o.lockedAccounts.map((u) => <li key={u.id}><Badge variant="warning">Bloqueada</Badge> {u.display_name} (@{u.username}) hasta {fmtDate(u.locked_until)}</li>)}
                </ul>
              </Section>
            )}
          </div>
        )}
      </QueryState>
      <Tabs defaultValue="logs">
        <TabsList><TabsTrigger value="logs">Historial de accesos</TabsTrigger><TabsTrigger value="sessions">Sesiones activas</TabsTrigger></TabsList>
        <TabsContent value="logs">
          <DataTable columns={logCols} rows={logs.data?.items} total={logs.data?.total} loading={logs.isLoading} error={logs.error} table={table} searchPlaceholder="Usuario…" rowKey={(r) => String(r.id)}
            toolbar={<NativeSelect aria-label="Evento" className="w-48" value={event} onChange={(e) => setEvent(e.target.value)}><option value="">Todos los eventos</option>{Object.entries(EVENT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect>} />
        </TabsContent>
        <TabsContent value="sessions">
          <DataTable rows={sessions.data} loading={sessions.isLoading} error={sessions.error} rowKey={(r) => r.id} columns={[
            { id: 'user', header: 'Usuario', cell: ({ row }) => row.original.display_name },
            { id: 'method', header: 'Método', cell: ({ row }) => <span>{row.original.method === 'discord' ? 'Discord' : 'Contraseña'} {row.original.mfa_verified ? <Badge variant="success">2FA</Badge> : null}</span> },
            { id: 'ip', header: 'IP', cell: ({ row }) => <Mono>{row.original.ip_masked}</Mono> },
            { id: 'agent', header: 'Dispositivo', cell: ({ row }) => <span className="line-clamp-1 max-w-56 text-xs text-muted-foreground">{row.original.user_agent}</span> },
            { id: 'seen', header: 'Última actividad', cell: ({ row }) => fmtRelative(row.original.last_seen_at) },
            { id: 'exp', header: 'Expira', cell: ({ row }) => fmtDate(row.original.expires_at) },
            ...(can('security.manage') ? [{ id: 'revoke', header: '', cell: ({ row }: { row: { original: Sess } }) => <ConfirmReason title="Revocar sesión" description="El usuario será desconectado inmediatamente." destructive trigger={<Button size="sm" variant="ghost">Revocar</Button>} onConfirm={(reason) => revoke.mutateAsync({ id: row.original.id, reason })} /> } as ColumnDef<Sess, unknown>] : []),
          ]} />
        </TabsContent>
      </Tabs>
    </>
  );
}
