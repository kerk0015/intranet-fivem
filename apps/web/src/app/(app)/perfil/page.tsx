'use client';
import { Gamepad2, LogOut, MonitorSmartphone } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { KeyValue, Mono, PageHeader, QueryState, Section } from '@/components/common';
import { ChangePasswordForm, MfaSetup } from '@/components/security-forms';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Avatar } from '@/components/ui/misc';
import { api, ApiError, navigateToApi } from '@/lib/api';
import { fmtDate, fmtRelative } from '@/lib/format';
import { useAction, useApi, useMe } from '@/lib/hooks';

interface Sess { id: string; method: string; created_at: string; last_seen_at: string; expires_at: string; ip_masked: string | null; country: string | null; user_agent: string | null; current: boolean }
interface Hist { id: number; event: string; method: string; ip_masked: string | null; country: string | null; user_agent: string | null; detail: string | null; created_at: string }
const EVENT: Record<string, string> = { login_success: 'Acceso correcto', login_failed: 'Acceso fallido', mfa_required: 'Contraseña correcta (2FA pendiente)', mfa_failed: '2FA fallida', locked: 'Bloqueo', logout: 'Cierre de sesión', session_revoked: 'Sesión revocada', password_changed: 'Contraseña cambiada', password_reset: 'Contraseña restablecida', oauth_denied: 'Discord denegado', oauth_linked: 'Discord vinculado', mfa_enabled: '2FA activada', mfa_disabled: '2FA desactivada' };

function MfaDisable() {
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const m = useAction<{ password: string; code: string }>({ path: '/auth/mfa/disable', invalidate: [['me']], success: 'Verificación en dos pasos desactivada' });
  return (
    <div className="grid max-w-sm gap-2">
      <Field label="Contraseña"><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></Field>
      <Field label="Código actual"><Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" /></Field>
      <Button variant="outline" className="w-fit" disabled={!pw || code.length !== 6} loading={m.isPending} onClick={() => m.mutate({ password: pw, code })}>Desactivar 2FA</Button>
    </div>
  );
}

function ProfileInner() {
  const me = useMe();
  const params = useSearchParams();
  const sessions = useApi<Sess[]>(['auth', 'sessions'], '/auth/sessions');
  const history = useApi<Hist[]>(['auth', 'history'], '/auth/access-history');
  const [linkCode, setLinkCode] = useState<{ code: string; command: string } | null>(null);
  const revoke = useAction<{ id: string }>({ method: 'DELETE', path: (b) => `/auth/sessions/${b.id}`, invalidate: [['auth', 'sessions']], success: 'Sesión cerrada remotamente' });
  const revokeOthers = useAction({ path: '/auth/sessions/revoke-others', invalidate: [['auth', 'sessions']], success: 'Se cerraron las demás sesiones' });
  useEffect(() => {
    const d = params.get('discord');
    if (d === 'linked') toast.success('Discord vinculado correctamente.');
    if (d === 'already_linked') toast.error('Esa cuenta de Discord ya está vinculada a otro usuario.');
  }, [params]);
  const genCode = async () => {
    try { setLinkCode(await api<{ code: string; command: string }>('/identities/link-code', { method: 'POST' })); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : 'No se pudo generar el código.'); }
  };
  return (
    <QueryState query={me}>
      {(m) => (
        <>
          <PageHeader title="Mi perfil y seguridad" description="Tus datos, métodos de acceso, sesiones activas e historial de accesos." />
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Cuenta">
              <div className="flex gap-4">
                <Avatar src={m.user.avatarUrl} name={m.user.displayName} className="size-14" />
                <KeyValue items={[['Nombre', m.user.displayName], ['Usuario', `@${m.user.username}`], ['Rango', `${m.user.gradeLabel}${m.user.gradeSource === 'bm_admin_users' ? ' (bm_admin_users)' : ''}`], ['Departamentos', m.user.departments.map((d) => d.name).join(', ') || '—'], ['Sesión vía', m.session.method === 'discord' ? 'Discord' : 'Contraseña'], ['Expira', fmtDate(m.session.expiresAt)]]} />
              </div>
            </Section>
            <Section title="Vinculaciones">
              <div className="grid gap-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">Discord</span>
                  {m.user.discordId ? <><Badge variant="success">Vinculado</Badge><Mono>{m.user.discordId}</Mono></> : <Badge variant="secondary">No vinculado</Badge>}
                  {m.features.discord && !m.user.discordId && <Button size="sm" variant="outline" className="ml-auto" onClick={() => navigateToApi('/api/auth/discord?link=1')}>Vincular con Discord</Button>}
                </div>
                <div className="grid gap-2">
                  <span className="flex items-center gap-2 font-medium"><Gamepad2 className="size-4" /> Cuenta de FiveM</span>
                  <p className="text-xs text-muted-foreground">Genera un código y escríbelo en el juego. Se vincularán tus identificadores verificados (license, Steam y Discord).</p>
                  {linkCode ? <p className="rounded-lg border border-primary/40 bg-primary/10 p-3">Escribe en el chat del juego: <Mono>{linkCode.command}</Mono> <span className="text-xs text-muted-foreground">(válido 10 minutos)</span></p>
                    : <Button size="sm" variant="outline" className="w-fit" onClick={() => void genCode()}>Generar código de vinculación</Button>}
                </div>
              </div>
            </Section>
            <Section title="Contraseña" description="Al cambiarla se cierran tus demás sesiones.">
              <ChangePasswordForm requireCurrent={m.session.method === 'password'} />
            </Section>
            <Section title="Verificación en dos pasos (TOTP)" actions={m.user.totpEnabled ? <Badge variant="success">Activada</Badge> : <Badge variant="warning">Desactivada</Badge>}>
              {m.user.totpEnabled ? (m.user.grade >= 80 ? <p className="text-sm text-muted-foreground">Tu rango requiere mantenerla activa.</p> : <MfaDisable />) : <MfaSetup />}
            </Section>
            <Section title="Sesiones activas" className="lg:col-span-2" actions={<Button size="sm" variant="outline" onClick={() => revokeOthers.mutate(undefined)}><LogOut /> Cerrar las demás</Button>}>
              <QueryState query={sessions}>
                {(list) => (
                  <ul className="divide-y divide-border text-sm">{list.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center gap-3 py-2">
                      <MonitorSmartphone className="size-4 text-muted-foreground" />
                      <span className="line-clamp-1 max-w-md flex-1 text-xs">{s.user_agent ?? 'Dispositivo desconocido'}</span>
                      <Mono>{s.ip_masked ?? '—'}</Mono>{s.country && <Badge variant="outline">{s.country}</Badge>}
                      <span className="text-xs text-muted-foreground">activa {fmtRelative(s.last_seen_at)}</span>
                      {s.current ? <Badge>Esta sesión</Badge> : <Button size="sm" variant="ghost" onClick={() => revoke.mutate({ id: s.id })}>Cerrar</Button>}
                    </li>
                  ))}</ul>
                )}
              </QueryState>
            </Section>
            <Section title="Historial de accesos" description="Últimos 50 eventos de tu cuenta" className="lg:col-span-2">
              <QueryState query={history}>
                {(list) => (
                  <ul className="divide-y divide-border text-sm">{list.map((h) => (
                    <li key={h.id} className="flex flex-wrap items-center gap-3 py-2">
                      <Badge variant={['login_failed', 'mfa_failed', 'locked', 'oauth_denied'].includes(h.event) ? 'destructive' : 'secondary'}>{EVENT[h.event] ?? h.event}</Badge>
                      <span className="text-xs">{h.method === 'discord' ? 'Discord' : h.method === 'password' ? 'Contraseña' : 'Sistema'}</span>
                      <Mono>{h.ip_masked ?? '—'}</Mono>{h.country && <Badge variant="outline">{h.country}</Badge>}
                      <span className="ml-auto text-xs text-muted-foreground">{fmtDate(h.created_at)}</span>
                    </li>
                  ))}</ul>
                )}
              </QueryState>
            </Section>
          </div>
        </>
      )}
    </QueryState>
  );
}

export default function ProfilePage() {
  return <Suspense fallback={null}><ProfileInner /></Suspense>;
}
