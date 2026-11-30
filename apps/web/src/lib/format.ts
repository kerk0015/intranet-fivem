export const TZ = 'America/Argentina/Buenos_Aires';

export function fmtDate(v: string | number | Date | null | undefined, opts: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'short' }): string {
  if (v === null || v === undefined || v === '') return '—';
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime()) || d.getFullYear() < 2000) return '—';
  return new Intl.DateTimeFormat('es-AR', { ...opts, timeZone: TZ }).format(d);
}

export function fmtDay(v: string | Date | null | undefined) {
  return fmtDate(v, { dateStyle: 'medium' });
}

export function fmtRelative(v: string | Date | null | undefined): string {
  if (!v) return '—';
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  const diff = (d.getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  return rtf.format(Math.round(diff / 86400), 'day');
}

export function fmtNumber(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? new Intl.NumberFormat('es-AR').format(n) : '—';
}

/** Moneda virtual IC del juego (no es dinero real). */
export function fmtMoneyIC(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? `$${new Intl.NumberFormat('es-AR').format(n)}` : '—';
}

export function fmtDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

export const GRADE_LABEL: Record<number, string> = { 0: 'Sin acceso', 30: 'Moderador', 50: 'Administrador', 80: 'Head Staff', 90: 'COO', 100: 'CEO' };
export const GRADE_OPTIONS = [30, 50, 80, 90, 100] as const;
