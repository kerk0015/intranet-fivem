'use client';
import { animate, motion, useInView, useMotionValue, useTransform } from 'motion/react';
import { CircleAlert, Inbox, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Skeleton } from './ui/skeleton';

export function PageHeader({ title, description, actions, children }: { title: string; description?: string; actions?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Contador animado (respeta prefers-reduced-motion vía CSS global). */
export function AnimatedNumber({ value, format = (n: number) => new Intl.NumberFormat('es-AR').format(Math.round(n)) }: { value: number; format?: (n: number) => string }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => format(v));
  React.useEffect(() => {
    if (!inView) return;
    const c = animate(mv, value, { duration: 0.8, ease: 'easeOut' });
    return () => c.stop();
  }, [inView, value, mv]);
  return <motion.span ref={ref}>{text}</motion.span>;
}

export function StatCard({ label, value, icon, hint, tone = 'default', href, unavailable }: {
  label: string; value: number | null | undefined; icon?: React.ReactNode; hint?: string; tone?: 'default' | 'success' | 'warning' | 'danger'; href?: string; unavailable?: string;
}) {
  const toneCls = { default: 'text-primary bg-primary/10', success: 'text-success bg-success/10', warning: 'text-warning bg-warning/10', danger: 'text-destructive bg-destructive/10' }[tone];
  const body = (
    <Card className={cn('group h-full p-4 transition-colors', href && 'hover:border-primary/50')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="line-clamp-2 text-xs font-medium text-muted-foreground">{label}</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums tracking-tight">
            {value === null || value === undefined ? <span className="text-sm font-medium text-muted-foreground" title={unavailable}>No disponible</span> : <AnimatedNumber value={value} />}
          </p>
          {(hint || (value == null && unavailable)) && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{value == null && unavailable ? unavailable : hint}</p>}
        </div>
        {icon && <div className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4', toneCls)}>{icon}</div>}
      </div>
    </Card>
  );
  return href ? <Link href={href} className="block focus-visible:outline-2 focus-visible:outline-ring rounded-xl">{body}</Link> : body;
}

export function EmptyState({ title, description, icon, action }: { title: string; description?: string; icon?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border px-6 py-12 text-center">
      <div className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-5">{icon ?? <Inbox />}</div>
      <div>
        <p className="text-sm font-medium">{title}</p>
        {description && <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof ApiError ? error.message : 'No se pudo cargar la información.';
  const cid = error instanceof ApiError ? error.correlationId : undefined;
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center">
      <CircleAlert className="size-6 text-destructive" />
      <div>
        <p className="text-sm font-medium">{msg}</p>
        {cid && <p className="mt-1 font-mono text-[11px] text-muted-foreground">ID de correlación: {cid}</p>}
      </div>
      {onRetry && <Button variant="outline" size="sm" onClick={onRetry}><RefreshCw /> Reintentar</Button>}
    </div>
  );
}

/** Envuelve una consulta: skeleton mientras carga, error con reintento, contenido al completar. */
export function QueryState<T>({ query, children, skeleton }: { query: { data: T | undefined; isLoading: boolean; error: unknown; refetch: () => unknown }; children: (data: T) => React.ReactNode; skeleton?: React.ReactNode }) {
  if (query.isLoading) return <>{skeleton ?? <div className="grid gap-3"><Skeleton className="h-24" /><Skeleton className="h-64" /></div>}</>;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (query.data === undefined) return null;
  return <>{children(query.data)}</>;
}

/** Distingue datos en tiempo real (bridge) de datos persistidos (SQL). */
export function SourceBadge({ live }: { live: boolean }) {
  return live ? (
    <Badge variant="success"><span className="size-1.5 animate-pulse rounded-full bg-success" /> En vivo</Badge>
  ) : (
    <Badge variant="secondary">Persistido</Badge>
  );
}

export function Section({ title, description, actions, children, className }: { title: string; description?: string; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <div className="flex flex-wrap items-start justify-between gap-2 p-5 pb-3">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {actions}
      </div>
      <div className="p-5 pt-0">{children}</div>
    </Card>
  );
}

export function KeyValue({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{k}</dt>
          <dd className="mt-0.5 truncate text-sm">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Mono({ children }: { children: React.ReactNode }) {
  return <span className="font-mono text-xs">{children}</span>;
}
