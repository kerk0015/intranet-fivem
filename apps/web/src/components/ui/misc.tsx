'use client';
import { Avatar as AV, Progress as PR, Switch as SW, Tabs as TB } from 'radix-ui';
import * as React from 'react';
import { cn } from '@/lib/utils';

export function Avatar({ src, name, className }: { src?: string | null; name: string; className?: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
  return (
    <AV.Root className={cn('relative inline-flex size-8 shrink-0 overflow-hidden rounded-full bg-muted', className)}>
      {src && <AV.Image src={src} alt={name} className="size-full object-cover" referrerPolicy="no-referrer" />}
      <AV.Fallback className="flex size-full items-center justify-center bg-gradient-to-br from-primary to-secondary text-xs font-semibold text-white" delayMs={src ? 400 : 0}>{initials}</AV.Fallback>
    </AV.Root>
  );
}

export function Switch({ className, ...p }: React.ComponentProps<typeof SW.Root>) {
  return (
    <SW.Root className={cn('peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors data-[state=checked]:bg-primary data-[state=unchecked]:bg-muted disabled:opacity-50', className)} {...p}>
      <SW.Thumb className="pointer-events-none block size-4 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0" />
    </SW.Root>
  );
}

export function ProgressBar({ value, max = 100, className, indicatorClassName, label }: { value: number | null; max?: number; className?: string; indicatorClassName?: string; label: string }) {
  const pct = value === null ? 0 : Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <PR.Root aria-label={label} value={value === null ? null : pct} className={cn('relative h-2 w-full overflow-hidden rounded-full bg-muted', className)}>
      <PR.Indicator className={cn('h-full rounded-full bg-primary transition-[width] duration-500', indicatorClassName)} style={{ width: `${pct}%` }} />
    </PR.Root>
  );
}

export const Tabs = TB.Root;
export function TabsList({ className, ...p }: React.ComponentProps<typeof TB.List>) {
  return <TB.List className={cn('flex h-auto w-full flex-wrap items-center gap-1 overflow-x-auto rounded-lg border border-border bg-card p-1 text-muted-foreground', className)} {...p} />;
}
export function TabsTrigger({ className, ...p }: React.ComponentProps<typeof TB.Trigger>) {
  return <TB.Trigger className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors hover:text-foreground data-[state=active]:bg-muted data-[state=active]:text-foreground [&_svg]:size-4', className)} {...p} />;
}
export function TabsContent({ className, ...p }: React.ComponentProps<typeof TB.Content>) {
  return <TB.Content className={cn('mt-4 focus-visible:outline-none', className)} {...p} />;
}

export function Separator({ className }: { className?: string }) {
  return <div role="separator" className={cn('h-px w-full bg-border', className)} />;
}
