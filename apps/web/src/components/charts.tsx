'use client';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState } from './common';

/**
 * Gráficos con la paleta categórica validada (--chart-1..5), marcas finas, una sola escala Y,
 * tooltip en hover y leyenda solo cuando hay 2 o más series.
 */
export const SERIES = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

const axis = { stroke: 'var(--muted-foreground)', fontSize: 11, tickLine: false, axisLine: false } as const;
const tooltipStyle = {
  contentStyle: { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12, color: 'var(--foreground)' },
  labelStyle: { color: 'var(--muted-foreground)' },
  cursor: { stroke: 'var(--muted-foreground)', strokeDasharray: '3 3', fill: 'color-mix(in oklab, var(--muted) 50%, transparent)' },
};

export interface SeriesDef { key: string; label: string }

export function TimeAreaChart({ data, x, series, height = 240, xFormat }: { data: Record<string, unknown>[]; x: string; series: SeriesDef[]; height?: number; xFormat?: (v: string) => string }) {
  if (!data.length) return <EmptyState title="Sin datos en el periodo" description="No hay registros para el rango seleccionado." />;
  return (
    <div role="img" aria-label={`Gráfico de ${series.map((s) => s.label).join(', ')}`} style={{ height }}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <defs>
            {series.map((s, i) => (
              <linearGradient key={s.key} id={`g-${s.key}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={SERIES[i]} stopOpacity={0.25} />
                <stop offset="100%" stopColor={SERIES[i]} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey={x} {...axis} {...(xFormat ? { tickFormatter: xFormat } : {})} minTickGap={24} />
          <YAxis {...axis} allowDecimals={false} width={44} />
          <Tooltip {...tooltipStyle} {...(xFormat ? { labelFormatter: (v: unknown) => xFormat(String(v)) } : {})} />
          {series.length > 1 && <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />}
          {series.map((s, i) => <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={SERIES[i]} strokeWidth={2} fill={`url(#g-${s.key})`} dot={false} activeDot={{ r: 4 }} />)}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SimpleBarChart({ data, x, series, height = 240, layout = 'vertical-bars', stacked, xFormat }: {
  data: Record<string, unknown>[]; x: string; series: SeriesDef[]; height?: number; layout?: 'vertical-bars' | 'horizontal-bars'; stacked?: boolean; xFormat?: (v: string) => string;
}) {
  if (!data.length) return <EmptyState title="Sin datos en el periodo" description="No hay registros para el rango seleccionado." />;
  const horizontal = layout === 'horizontal-bars';
  return (
    <div role="img" aria-label={`Gráfico de barras: ${series.map((s) => s.label).join(', ')}`} style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 8, right: 8, left: horizontal ? 8 : -16, bottom: 0 }} barCategoryGap="20%">
          <CartesianGrid stroke="var(--chart-grid)" vertical={horizontal} horizontal={!horizontal} />
          {horizontal ? (
            <>
              <XAxis type="number" {...axis} allowDecimals={false} />
              <YAxis type="category" dataKey={x} {...axis} width={120} />
            </>
          ) : (
            <>
              <XAxis dataKey={x} {...axis} {...(xFormat ? { tickFormatter: xFormat } : {})} minTickGap={8} />
              <YAxis {...axis} allowDecimals={false} width={44} />
            </>
          )}
          <Tooltip {...tooltipStyle} {...(xFormat ? { labelFormatter: (v: unknown) => xFormat(String(v)) } : {})} />
          {series.length > 1 && <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />}
          {series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} fill={SERIES[i]} stroke="var(--card)" strokeWidth={stacked ? 2 : 0}
              radius={stacked ? 0 : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={36} {...(stacked ? { stackId: 'a' } : {})} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Pivota filas {day, type, count} a {day, [type]: count} para barras apiladas. */
export function pivot(rows: { [k: string]: unknown }[], xKey: string, seriesKey: string, valueKey: string): { data: Record<string, unknown>[]; keys: string[] } {
  const keys = [...new Set(rows.map((r) => String(r[seriesKey])))];
  const map = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    const x = String(r[xKey]);
    const e = map.get(x) ?? { [xKey]: x };
    e[String(r[seriesKey])] = Number(r[valueKey]);
    map.set(x, e);
  }
  return { data: [...map.values()], keys };
}
