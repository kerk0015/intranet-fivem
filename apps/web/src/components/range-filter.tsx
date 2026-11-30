'use client';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { Input } from './ui/input';

export type Range = { range: 'day' | 'week' | 'month' | 'custom'; from?: string; to?: string };

export function rangeQs(r: Range): string {
  const sp = new URLSearchParams({ range: r.range });
  if (r.range === 'custom' && r.from && r.to) { sp.set('from', new Date(r.from).toISOString()); sp.set('to', new Date(`${r.to}T23:59:59`).toISOString()); }
  return `?${sp.toString()}`;
}

/** Filtro de periodo: día, semana, mes o rango personalizado. */
export function RangeFilter({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  const opts: [Range['range'], string][] = [['day', '24 h'], ['week', '7 días'], ['month', '30 días'], ['custom', 'Personalizado']];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="radiogroup" aria-label="Periodo" className="inline-flex rounded-lg border border-border bg-card p-0.5">
        {opts.map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={value.range === k} onClick={() => onChange({ ...value, range: k })}
            className={cn('rounded-md px-3 py-1 text-xs font-medium transition-colors', value.range === k ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}>{l}</button>
        ))}
      </div>
      {value.range === 'custom' && (
        <div className="flex items-center gap-1.5">
          <Input type="date" aria-label="Desde" className="h-8 w-36" value={value.from ?? ''} onChange={(e) => onChange({ ...value, from: e.target.value })} />
          <span className="text-xs text-muted-foreground">a</span>
          <Input type="date" aria-label="Hasta" className="h-8 w-36" value={value.to ?? ''} onChange={(e) => onChange({ ...value, to: e.target.value })} />
        </div>
      )}
    </div>
  );
}
