'use client';
import { Check, Lock } from 'lucide-react';
import { Fragment, useState } from 'react';
import { ConfirmReason } from '@/components/confirm';
import { PageHeader, QueryState, Section } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAction, useApi, useCan } from '@/lib/hooks';

interface Ranks {
  roles: { id: number; key: string; name: string; grade: number | null; is_system: number; permissions: string[] }[];
  catalog: { key: string; description: string; module: string; ceoOnly: boolean }[];
  inGameAdminPermissions: { grade: number; permission: string; allowed: number }[];
  legacyRanks: { id: number; name: string }[]; note: string;
}

export default function RanksPage() {
  const can = useCan();
  const q = useApi<Ranks>(['ranks'], '/ranks');
  const [draft, setDraft] = useState<Record<number, Set<string>>>({});
  const save = useAction<{ id: number; permissions: string[]; reason: string }>({ method: 'PUT', path: (b) => `/ranks/${b.id}/permissions`, invalidate: [['ranks']], success: 'Permisos del rango actualizados', onSuccess: () => setDraft({}) });
  const editable = can('ranks.manage');
  return (
    <>
      <PageHeader title="Rangos y permisos" description="Jerarquía de bm_admin_users.grade (0 · 30 · 50 · 80 · 90 · 100) con permisos granulares por módulo y acción, verificados siempre en el backend." />
      <QueryState query={q}>
        {(d) => {
          const roles = d.roles.filter((r) => r.grade !== 0);
          const modules = [...new Set(d.catalog.map((c) => c.module))];
          const has = (r: Ranks['roles'][number], k: string) => (draft[r.id] ?? new Set(r.permissions)).has(k);
          const toggle = (r: Ranks['roles'][number], k: string) => setDraft((prev) => {
            const set = new Set(prev[r.id] ?? r.permissions);
            if (set.has(k)) set.delete(k); else set.add(k);
            return { ...prev, [r.id]: set };
          });
          return (
            <div className="grid gap-4">
              <Section title="Matriz de permisos" description={editable ? 'Haz clic para modificar (el CEO conserva siempre todos los permisos; los exclusivos de CEO no pueden asignarse).' : 'Solo lectura. La edición está reservada al CEO.'}
                actions={editable && Object.keys(draft).length > 0 && (
                  <div className="flex gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setDraft({})}>Descartar</Button>
                    {Object.entries(draft).map(([id, set]) => {
                      const role = roles.find((r) => r.id === Number(id))!;
                      return <ConfirmReason key={id} title={`Guardar permisos de ${role.name}`} description="Afecta inmediatamente a todos los usuarios con este rango." trigger={<Button size="sm">Guardar {role.name}</Button>} onConfirm={(reason) => save.mutateAsync({ id: Number(id), permissions: [...set], reason })} />;
                    })}
                  </div>
                )}>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-xs">
                    <thead><tr className="text-muted-foreground"><th className="py-2 text-left font-medium">Permiso</th>{roles.map((r) => <th key={r.id} className="px-2 text-center font-medium">{r.name}<br /><span className="font-normal">{r.grade}</span></th>)}</tr></thead>
                    <tbody>{modules.map((m) => (
                      <Fragment key={m}>
                        <tr><td colSpan={roles.length + 1} className="pt-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{m}</td></tr>
                        {d.catalog.filter((c) => c.module === m).map((c) => (
                          <tr key={c.key} className="border-t border-border">
                            <td className="py-1.5 pr-2"><span>{c.description}</span> <span className="font-mono text-[10px] text-muted-foreground">{c.key}</span>{c.ceoOnly && <Badge variant="violet" className="ml-1">Solo CEO</Badge>}</td>
                            {roles.map((r) => {
                              const on = has(r, c.key);
                              const locked = !editable || r.grade === 100 || c.ceoOnly;
                              return (
                                <td key={r.id} className="px-2 text-center">
                                  <button type="button" disabled={locked} onClick={() => toggle(r, c.key)} aria-pressed={on} aria-label={`${c.key} para ${r.name}`}
                                    className={cn('mx-auto flex size-6 items-center justify-center rounded border', on ? 'border-primary bg-primary/20 text-primary' : 'border-border text-transparent', !locked && 'hover:border-primary', locked && 'cursor-not-allowed opacity-70')}>
                                    {on ? <Check className="size-3.5" /> : locked && r.grade === 100 ? <Lock className="size-3" /> : null}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </Fragment>
                    ))}</tbody>
                  </table>
                </div>
              </Section>
              <div className="grid gap-4 lg:grid-cols-2">
                <Section title="Acciones in-game por grado (admin_permissions)" description={d.note}>
                  {d.inGameAdminPermissions.length === 0 ? <p className="text-sm text-muted-foreground">La tabla admin_permissions está vacía en esta base.</p> : (
                    <div className="grid gap-2">{[...new Set(d.inGameAdminPermissions.map((p) => p.grade))].map((g) => (
                      <div key={g} className="flex flex-wrap items-center gap-1 text-sm"><Badge variant="violet" className="w-12 justify-center">{g}</Badge>{d.inGameAdminPermissions.filter((p) => p.grade === g).map((p) => <Badge key={p.permission} variant={p.allowed ? 'success' : 'secondary'}>{p.permission}</Badge>)}</div>
                    ))}</div>
                  )}
                </Section>
                <Section title="Rangos legacy (rangos_administradores)" description="Tabla del panel antiguo; solo referencia, no otorga acceso.">
                  <div className="flex flex-wrap gap-1">{d.legacyRanks.map((r) => <Badge key={r.id} variant="outline">{r.id}: {r.name}</Badge>)}</div>
                </Section>
              </div>
            </div>
          );
        }}
      </QueryState>
    </>
  );
}
