'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell, ChevronRight, LogOut, Menu, Moon, PanelLeftClose, PanelLeft, Search, Sun, User, Wifi, WifiOff, X,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import * as React from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { fmtRelative } from '@/lib/format';
import { useMe, type Me, type NavSection } from '@/lib/hooks';
import { closeSocket, getSocket } from '@/lib/socket';
import { cn } from '@/lib/utils';
import { NavIcon } from '../icon';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Dialog, DialogContent } from '../ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Popover, PopoverContent, PopoverTrigger, Tooltip } from '../ui/menus';
import { Avatar } from '../ui/misc';
import { Skeleton } from '../ui/skeleton';
import { CommandPalette } from './command-palette';

interface ServerStatus { online: boolean; players: number; maxPlayers: number; bridgeConnected: boolean; lastHeartbeatAt: string | null }
interface Notif { id: number; type: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }

/** Preferencia local (solo conveniencia por navegador). El shell se renderiza tras cargar /auth/me, nunca en SSR. */
function useLocalStorage(key: string, initial: boolean): [boolean, (v: boolean) => void] {
  const [v, setV] = React.useState(() => {
    if (typeof window === 'undefined') return initial;
    try { const s = localStorage.getItem(key); return s === null ? initial : s === '1'; } catch { return initial; }
  });
  return [v, (n: boolean) => { setV(n); try { localStorage.setItem(key, n ? '1' : '0'); } catch { /* ignorar */ } }];
}

function Sidebar({ navigation, collapsed, onNavigate }: { navigation: NavSection[]; collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const allHrefs = navigation.flatMap((s) => s.items.map((i) => i.href.split('?')[0]!));
  const isActive = (href: string) => {
    const base = href.split('?')[0]!;
    if (pathname === base) return true;
    // Activo por prefijo solo si no hay otra entrada más específica que coincida.
    return pathname.startsWith(`${base}/`) && !allHrefs.some((h) => h !== base && h.startsWith(base) && (pathname === h || pathname.startsWith(`${h}/`)));
  };
  return (
    <nav aria-label="Navegación principal" className="flex-1 overflow-y-auto px-2 py-3">
      {navigation.map((s) => (
        <div key={s.key} className="mb-4">
          {!collapsed && <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">{s.label}</p>}
          <ul className="grid gap-0.5">
            {s.items.map((i) => {
              const active = isActive(i.href);
              const link = (
                <Link
                  href={i.href}
                  onClick={onNavigate}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] text-sidebar-foreground/80 transition-colors hover:bg-white/5 hover:text-sidebar-foreground',
                    active && 'bg-primary/15 font-medium text-sidebar-foreground ring-1 ring-inset ring-primary/30',
                    collapsed && 'justify-center px-0',
                  )}
                >
                  <NavIcon name={i.icon} className={cn('size-4 shrink-0', active ? 'text-primary' : 'text-sidebar-foreground/60')} />
                  {!collapsed && <span className="truncate">{i.label}</span>}
                </Link>
              );
              return <li key={i.key}>{collapsed ? <Tooltip content={i.label} side="right">{link}</Tooltip> : link}</li>;
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Estado de la conexión Socket.IO como store externo (sin setState dentro de efectos). */
function useRealtimeConnected(): boolean {
  return React.useSyncExternalStore(
    (cb) => { const s = getSocket(); s.on('connect', cb); s.on('disconnect', cb); return () => { s.off('connect', cb); s.off('disconnect', cb); }; },
    () => getSocket().connected,
    () => false,
  );
}

function ServerIndicator() {
  const realtime = useRealtimeConnected();
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['status'], queryFn: () => api<{ fivem: ServerStatus }>('/status'), refetchInterval: 30_000 });
  React.useEffect(() => {
    const s = getSocket();
    const h = (p: ServerStatus) => qc.setQueryData(['status'], (old: { fivem: ServerStatus } | undefined) => (old ? { ...old, fivem: p } : old));
    s.on('server:status', h);
    return () => { s.off('server:status', h); };
  }, [qc]);
  const f = status.data?.fivem;
  return (
    <div className="hidden items-center gap-2 md:flex">
      <Tooltip content={f?.online ? `Último heartbeat ${fmtRelative(f.lastHeartbeatAt)}` : 'El bridge de FiveM no está enviando datos'}>
        <Link href="/sistema" className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-muted">
          <span className={cn('size-2 rounded-full', f?.online ? 'bg-success shadow-[0_0_8px] shadow-success' : 'bg-destructive')} />
          {f?.online ? <>FiveM · <span className="tabular-nums">{f.players}/{f.maxPlayers}</span></> : 'FiveM desconectado'}
        </Link>
      </Tooltip>
      <Tooltip content={realtime ? 'Tiempo real conectado' : 'Tiempo real desconectado (reintentando)'}>
        <span className={cn('flex items-center', realtime ? 'text-success' : 'text-muted-foreground')} aria-label={realtime ? 'Tiempo real conectado' : 'Tiempo real desconectado'}>
          {realtime ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
        </span>
      </Tooltip>
    </div>
  );
}

function Notifications() {
  const qc = useQueryClient();
  const router = useRouter();
  const q = useQuery({ queryKey: ['notifications', 'menu'], queryFn: () => api<{ items: Notif[]; unread: number }>('/notifications?limit=15') });
  React.useEffect(() => {
    const s = getSocket();
    const h = (n: { title: string; body: string | null; type: string; link: string | null }) => {
      const fn = n.type === 'error' || n.type === 'security' ? toast.error : n.type === 'warning' ? toast.warning : toast.info;
      fn(n.title, { description: n.body ?? undefined, ...(n.link ? { action: { label: 'Ver', onClick: () => router.push(n.link!) } } : {}) });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    s.on('notification:new', h);
    return () => { s.off('notification:new', h); };
  }, [qc, router]);
  const markAll = async () => { await api('/notifications/read', { method: 'POST', body: {} }); void qc.invalidateQueries({ queryKey: ['notifications'] }); };
  const unread = q.data?.unread ?? 0;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Notificaciones${unread ? ` (${unread} sin leer)` : ''}`} className="relative">
          <Bell />
          {unread > 0 && <span className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white tabular-nums">{unread > 99 ? '99+' : unread}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-96">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-sm font-semibold">Notificaciones</p>
          {unread > 0 && <button type="button" className="text-xs text-primary hover:underline" onClick={() => void markAll()}>Marcar todas como leídas</button>}
        </div>
        <ul className="max-h-96 overflow-y-auto">
          {q.isLoading && <li className="p-4"><Skeleton className="h-12" /></li>}
          {q.data?.items.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">No tienes notificaciones.</li>}
          {q.data?.items.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => { if (!n.read_at) void api('/notifications/read', { method: 'POST', body: { ids: [n.id] } }).then(() => qc.invalidateQueries({ queryKey: ['notifications'] })); if (n.link) router.push(n.link); }}
                className={cn('flex w-full gap-3 border-b border-border px-4 py-3 text-left last:border-0 hover:bg-muted/50', !n.read_at && 'bg-primary/5')}>
                <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.read_at ? 'bg-transparent' : 'bg-primary')} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{n.title}</span>
                  {n.body && <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>}
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">{fmtRelative(n.created_at)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <Link href="/notificaciones" className="block border-t border-border px-4 py-2.5 text-center text-xs text-primary hover:underline">Ver centro de notificaciones</Link>
      </PopoverContent>
    </Popover>
  );
}

function Breadcrumbs({ navigation }: { navigation: NavSection[] }) {
  const pathname = usePathname();
  const crumbs: { label: string; href: string }[] = [];
  const all = navigation.flatMap((s) => s.items.map((i) => ({ ...i, section: s.label })));
  const best = all.filter((i) => pathname === i.href.split('?')[0] || pathname.startsWith(`${i.href.split('?')[0]}/`)).sort((a, b) => b.href.length - a.href.length)[0];
  if (best) {
    crumbs.push({ label: best.section, href: '' });
    crumbs.push({ label: best.label, href: best.href });
    if (pathname !== best.href.split('?')[0]) crumbs.push({ label: 'Detalle', href: pathname });
  } else if (pathname.startsWith('/perfil')) crumbs.push({ label: 'Mi perfil', href: '/perfil' });
  return (
    <nav aria-label="Ruta de navegación" className="hidden min-w-0 items-center gap-1 text-sm text-muted-foreground sm:flex">
      {crumbs.map((c, i) => (
        <React.Fragment key={`${c.label}-${i}`}>
          {i > 0 && <ChevronRight className="size-3.5 shrink-0" />}
          {c.href && i < crumbs.length - 1 ? <Link href={c.href} className="truncate hover:text-foreground">{c.label}</Link> : <span className={cn('truncate', i === crumbs.length - 1 && 'text-foreground')}>{c.label}</span>}
        </React.Fragment>
      ))}
    </nav>
  );
}

/** Comunicados obligatorios: se muestran hasta confirmar su lectura. */
function MandatoryAnnouncements() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['announcements', 'pending-ack'], queryFn: () => api<{ id: number; title: string; body: string; is_direction: number }[]>('/announcements/pending-ack') });
  const first = q.data?.[0];
  if (!first) return null;
  return (
    <Dialog open onOpenChange={() => undefined}>
      <DialogContent title={first.title} description={first.is_direction ? 'Comunicado de Dirección · lectura obligatoria' : 'Comunicado de lectura obligatoria'} onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()}>
        <div className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed">{first.body}</div>
        <Button onClick={async () => { await api(`/announcements/${first.id}/read`, { method: 'POST', body: { acknowledge: true } }); void qc.invalidateQueries({ queryKey: ['announcements'] }); }}>
          He leído y acepto
        </Button>
      </DialogContent>
    </Dialog>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const { resolvedTheme, setTheme } = useTheme();
  const [collapsed, setCollapsed] = useLocalStorage('sidebar:collapsed', false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);

  React.useEffect(() => {
    const r = me.data?.restriction;
    if (r === 'mfa_pending') router.replace('/login/verificacion');
    else if (r && pathname !== '/primeros-pasos') router.replace('/primeros-pasos');
  }, [me.data?.restriction, pathname, router]);

  React.useEffect(() => {
    if (!me.data || me.data.restriction) return;
    const s = getSocket();
    const revoked = (p: { reason: string }) => { toast.error(`Tu sesión fue cerrada: ${p.reason}`); closeSocket(); qc.clear(); router.replace('/login'); };
    s.on('session:revoked', revoked);
    return () => { s.off('session:revoked', revoked); };
  }, [me.data, qc, router]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen((o) => !o); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // El tema guardado en el perfil se aplica una sola vez al iniciar (no debe revertir cambios posteriores).
  const themeSynced = React.useRef(false);
  React.useEffect(() => {
    if (themeSynced.current || !me.data) return;
    themeSynced.current = true;
    if (me.data.user.theme !== 'system') setTheme(me.data.user.theme);
  }, [me.data, setTheme]);

  if (me.isLoading) {
    return <div className="flex min-h-dvh items-center justify-center"><div className="flex flex-col items-center gap-3"><Skeleton className="size-10 rounded-full" /><p className="text-sm text-muted-foreground">Cargando intranet…</p></div></div>;
  }
  if (me.error || !me.data) {
    if (typeof window !== 'undefined') router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    return null;
  }
  const data: Me = me.data;
  if (data.restriction && pathname !== '/primeros-pasos') return null;

  const logout = async () => {
    try { await api('/auth/logout', { method: 'POST' }); } finally { closeSocket(); qc.clear(); router.replace('/login'); }
  };
  const toggleTheme = () => {
    const next = resolvedTheme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    void api('/auth/preferences', { method: 'PATCH', body: { theme: next } }).then(() => qc.invalidateQueries({ queryKey: ['me'] })).catch(() => undefined);
  };

  const brand = (
    <div className="flex h-14 items-center gap-2 border-b border-white/5 px-4">
      <div className="flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-secondary text-xs font-bold text-white">MR</div>
      {!collapsed && <span className="truncate text-sm font-semibold text-sidebar-foreground">Maleanteo RP - Intranet</span>}
    </div>
  );

  return (
    <div className="flex min-h-dvh">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[60] focus:rounded focus:bg-primary focus:px-3 focus:py-2 focus:text-white">Saltar al contenido</a>
      <aside className={cn('sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-sidebar transition-[width] duration-200 lg:flex', collapsed ? 'w-16' : 'w-64')}>
        {brand}
        <Sidebar navigation={data.navigation} collapsed={collapsed} />
        <div className="border-t border-white/5 p-2">
          <Button variant="ghost" size="sm" className="w-full justify-center text-sidebar-foreground/70 hover:bg-white/5" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}>
            {collapsed ? <PanelLeft /> : <><PanelLeftClose /> Contraer</>}
          </Button>
        </div>
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div className="fixed inset-0 z-50 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/60" onClick={() => setMobileOpen(false)} aria-hidden />
            <motion.aside initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} transition={{ type: 'tween', duration: 0.2 }} className="relative flex h-full w-72 flex-col bg-sidebar" aria-label="Menú">
              <div className="flex items-center justify-between pr-2">{brand}<Button variant="ghost" size="icon" onClick={() => setMobileOpen(false)} aria-label="Cerrar menú" className="text-sidebar-foreground"><X /></Button></div>
              <Sidebar navigation={data.navigation} collapsed={false} onNavigate={() => setMobileOpen(false)} />
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-border bg-background/85 px-3 backdrop-blur sm:px-5">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Abrir menú"><Menu /></Button>
          <Breadcrumbs navigation={data.navigation} />
          <div className="ml-auto flex items-center gap-1.5">
            <Button variant="outline" size="sm" className="hidden w-56 justify-start text-muted-foreground md:inline-flex" onClick={() => setPaletteOpen(true)}>
              <Search /> Buscar… <kbd className="ml-auto rounded border border-border px-1 text-[10px]">Ctrl K</kbd>
            </Button>
            <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setPaletteOpen(true)} aria-label="Buscar"><Search /></Button>
            <ServerIndicator />
            <Notifications />
            <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Cambiar tema">{resolvedTheme === 'dark' ? <Sun /> : <Moon />}</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="flex items-center gap-2 rounded-md p-1 hover:bg-muted" aria-label="Menú de usuario">
                  <Avatar src={data.user.avatarUrl} name={data.user.displayName} />
                  <span className="hidden text-left xl:block">
                    <span className="block max-w-32 truncate text-sm font-medium leading-tight">{data.user.displayName}</span>
                    <span className="block text-[11px] leading-tight text-muted-foreground">{data.user.gradeLabel}</span>
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel>
                  <span className="block text-sm text-foreground">{data.user.displayName}</span>
                  <span className="font-normal">@{data.user.username} · <Badge variant="violet">{data.user.gradeLabel}</Badge></span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => router.push('/perfil')}><User /> Mi perfil y seguridad</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => router.push('/notificaciones')}><Bell /> Notificaciones</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem destructive onSelect={() => void logout()}><LogOut /> Cerrar sesión</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main id="contenido" className="mx-auto w-full max-w-[1600px] flex-1 px-3 py-5 sm:px-6 sm:py-6">
          {/* Solo animación de entrada: un AnimatePresence con salida remontaría la página nueva al terminar la transición. */}
          <motion.div key={pathname} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            {children}
          </motion.div>
        </main>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} navigation={data.navigation} />
      {!data.restriction && <MandatoryAnnouncements />}
    </div>
  );
}
