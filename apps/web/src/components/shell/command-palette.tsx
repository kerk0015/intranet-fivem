'use client';
import { useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { Car, Search, Shield, Skull, User, UserCog } from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import { api } from '@/lib/api';
import type { NavSection } from '@/lib/hooks';
import { NavIcon } from '../icon';

interface SearchResult { type: string; id: string; label: string; sublabel: string | null; href: string }
const TYPE_ICON: Record<string, React.ReactNode> = { player: <User />, vehicle: <Car />, staff: <UserCog />, mafia: <Skull />, faction: <Shield /> };
const TYPE_LABEL: Record<string, string> = { player: 'Jugadores', vehicle: 'Vehículos', staff: 'Staff', mafia: 'Mafias', faction: 'Facciones' };

/** Buscador global (Ctrl + K): navegación + búsqueda en servidor con permisos aplicados por la API. */
export function CommandPalette({ open, onOpenChange, navigation }: { open: boolean; onOpenChange: (o: boolean) => void; navigation: NavSection[] }) {
  const router = useRouter();
  const [q, setQ] = React.useState('');
  const [debounced, setDebounced] = React.useState('');
  React.useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const results = useQuery({
    queryKey: ['search', debounced],
    queryFn: ({ signal }) => api<{ results: SearchResult[] }>(`/search?q=${encodeURIComponent(debounced)}`, { signal }),
    enabled: open && debounced.length >= 2,
  });
  const go = (href: string) => { onOpenChange(false); setQ(''); router.push(href); };
  const grouped = (results.data?.results ?? []).reduce<Record<string, SearchResult[]>>((acc, r) => { (acc[r.type] ??= []).push(r); return acc; }, {});

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content className="fixed left-1/2 top-[15vh] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-popover shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
          <DialogPrimitive.Title className="sr-only">Buscador global</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">Busca jugadores, vehículos, Staff, mafias, facciones o secciones.</DialogPrimitive.Description>
          <Command shouldFilter={false} loop className="text-sm">
            <div className="flex items-center gap-2 border-b border-border px-3">
              <Search className="size-4 text-muted-foreground" />
              <Command.Input value={q} onValueChange={setQ} placeholder="Buscar jugadores, matrículas, Staff, secciones…" className="h-12 w-full bg-transparent outline-none placeholder:text-muted-foreground" />
              <kbd className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">ESC</kbd>
            </div>
            <Command.List className="max-h-[60vh] overflow-y-auto p-2">
              <Command.Empty className="py-8 text-center text-muted-foreground">{debounced.length < 2 ? 'Escribe al menos 2 caracteres.' : results.isFetching ? 'Buscando…' : 'Sin resultados.'}</Command.Empty>
              {Object.entries(grouped).map(([type, items]) => (
                <Command.Group key={type} heading={TYPE_LABEL[type] ?? type} className="mb-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground">
                  {items.map((r) => (
                    <Command.Item key={`${r.type}:${r.id}`} value={`${r.type}:${r.id}`} onSelect={() => go(r.href)} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 data-[selected=true]:bg-muted [&_svg]:size-4 [&_svg]:text-muted-foreground">
                      {TYPE_ICON[r.type]}<span className="truncate">{r.label}</span>{r.sublabel && <span className="ml-auto truncate text-xs text-muted-foreground">{r.sublabel}</span>}
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
              {navigation.map((s) => {
                const items = s.items.filter((i) => !q || i.label.toLowerCase().includes(q.toLowerCase()));
                if (!items.length) return null;
                return (
                  <Command.Group key={s.key} heading={s.label} className="mb-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground">
                    {items.map((i) => (
                      <Command.Item key={i.key} value={`nav:${i.key}`} onSelect={() => go(i.href)} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 data-[selected=true]:bg-muted">
                        <NavIcon name={i.icon} className="size-4 text-muted-foreground" />{i.label}
                      </Command.Item>
                    ))}
                  </Command.Group>
                );
              })}
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
