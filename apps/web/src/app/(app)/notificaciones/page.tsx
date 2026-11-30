'use client';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { EmptyState, PageHeader, QueryState, Section } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/misc';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

const TYPES: Record<string, string> = { info: 'Informativas', admin: 'Administrativas', warning: 'Advertencias', error: 'Errores', security: 'Seguridad', direction: 'Dirección', ticket: 'Tickets', staff: 'Staff', faction: 'Facciones', mafia: 'Mafias', event: 'Eventos' };
interface N { id: number; type: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }

export default function NotificationsPage() {
  const qc = useQueryClient();
  const [unread, setUnread] = useState(false);
  const q = useApi<{ items: N[]; unread: number }>(['notifications', 'page', unread], `/notifications?limit=200${unread ? '&unread=true' : ''}`);
  const prefs = useApi<{ type: string; inApp: boolean; toast: boolean }[]>(['notifications', 'prefs'], '/notifications/preferences');
  const savePrefs = useAction<{ preferences: { type: string; inApp: boolean; toast: boolean }[] }>({ method: 'PUT', path: '/notifications/preferences', invalidate: [['notifications', 'prefs']], success: 'Preferencias guardadas' });
  const markAll = async () => { await api('/notifications/read', { method: 'POST', body: {} }); void qc.invalidateQueries({ queryKey: ['notifications'] }); };
  return (
    <>
      <PageHeader title="Notificaciones" description="Centro de notificaciones persistentes. Las nuevas llegan en tiempo real." actions={<Button variant="outline" onClick={() => void markAll()}><CheckCheck /> Marcar todas como leídas</Button>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Section title="Bandeja" actions={<label className="flex items-center gap-2 text-xs"><Switch checked={unread} onCheckedChange={setUnread} /> Solo no leídas</label>}>
          <QueryState query={q}>
            {(d) => d.items.length === 0 ? <EmptyState title="No hay notificaciones" /> : (
              <ul className="divide-y divide-border">{d.items.map((n) => (
                <li key={n.id} className={cn('flex gap-3 py-3', !n.read_at && 'bg-primary/5')}>
                  <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.read_at ? 'bg-transparent' : 'bg-primary')} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{n.link ? <Link href={n.link} className="hover:underline">{n.title}</Link> : n.title}</p>
                    {n.body && <p className="text-sm text-muted-foreground">{n.body}</p>}
                    <p className="mt-1 text-xs text-muted-foreground"><Badge variant="outline" className="mr-2">{TYPES[n.type] ?? n.type}</Badge>{fmtDate(n.created_at)}</p>
                  </div>
                </li>
              ))}</ul>
            )}
          </QueryState>
        </Section>
        <Section title="Preferencias" description="Las alertas de seguridad no pueden desactivarse.">
          <QueryState query={prefs}>
            {(list) => (
              <div className="grid gap-2 text-sm">
                <div className="grid grid-cols-[1fr_auto_auto] gap-3 text-xs text-muted-foreground"><span /><span>Bandeja</span><span>Aviso</span></div>
                {list.map((p) => (
                  <div key={p.type} className="grid grid-cols-[1fr_auto_auto] items-center gap-3">
                    <span>{TYPES[p.type] ?? p.type}</span>
                    <Switch aria-label={`Bandeja ${p.type}`} checked={p.inApp} disabled={p.type === 'security'} onCheckedChange={(c) => savePrefs.mutate({ preferences: list.map((x) => (x.type === p.type ? { ...x, inApp: c } : x)) })} />
                    <Switch aria-label={`Aviso ${p.type}`} checked={p.toast} onCheckedChange={(c) => savePrefs.mutate({ preferences: list.map((x) => (x.type === p.type ? { ...x, toast: c } : x)) })} />
                  </div>
                ))}
              </div>
            )}
          </QueryState>
        </Section>
      </div>
    </>
  );
}
