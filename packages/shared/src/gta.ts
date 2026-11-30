/** Hash Jenkins one-at-a-time (joaat) usado por GTA V para nombres de modelo. Devuelve uint32. */
export function joaat(input: string): number {
  const s = input.toLowerCase();
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h + s.charCodeAt(i)) >>> 0;
    h = (h + (h << 10)) >>> 0;
    h = (h ^ (h >>> 6)) >>> 0;
  }
  h = (h + (h << 3)) >>> 0;
  h = (h ^ (h >>> 11)) >>> 0;
  h = (h + (h << 15)) >>> 0;
  return h >>> 0;
}

/** Variantes con signo y sin signo (ESX puede guardar el hash como int32 con signo). */
export function joaatVariants(model: string): string[] {
  const u = joaat(model);
  const s = u > 0x7fffffff ? u - 0x100000000 : u;
  return [...new Set([String(u), String(s)])];
}

export function normalizeModelHash(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : NaN;
  if (!Number.isFinite(n)) return null;
  return n < 0 ? n + 0x100000000 : n;
}
