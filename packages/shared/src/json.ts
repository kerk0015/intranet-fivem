/**
 * Lectura segura de columnas JSON almacenadas como texto (LONGTEXT) en las tablas de FiveM.
 * Nunca lanza excepciones: los recursos de FiveM a veces guardan JSON inválido,
 * cadenas vacías, comillas dobles escapadas ("'{}'") o el literal "null".
 */
export type JsonParseResult<T> = { ok: true; value: T } | { ok: false; error: string; raw: string | null };

const MAX_JSON_LENGTH = 5 * 1024 * 1024; // 5 MB: evita bloquear el event loop con columnas corruptas

export function safeJsonParse<T = unknown>(raw: unknown): JsonParseResult<T> {
  if (raw === null || raw === undefined) return { ok: false, error: 'empty', raw: null };
  if (typeof raw === 'object') return { ok: true, value: raw as T }; // mysql2 ya parseó una columna JSON
  if (typeof raw !== 'string') return { ok: false, error: 'not_string', raw: String(raw) };
  let text = raw.trim();
  if (text.length === 0) return { ok: false, error: 'empty', raw };
  if (text.length > MAX_JSON_LENGTH) return { ok: false, error: 'too_large', raw: null };
  // Algunos recursos guardan el JSON envuelto en comillas simples: '{}'
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) text = text.slice(1, -1);
  try {
    return { ok: true, value: JSON.parse(text) as T };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'invalid_json', raw: raw.slice(0, 200) };
  }
}

/** Devuelve el valor parseado o `fallback` si no es válido o no cumple el guard. */
export function parseJsonOr<T>(raw: unknown, fallback: T, guard?: (v: unknown) => v is T): T {
  const r = safeJsonParse<unknown>(raw);
  if (!r.ok) return fallback;
  if (guard && !guard(r.value)) return fallback;
  if (r.value === null) return fallback;
  return r.value as T;
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Convierte un valor numérico de SQL/JSON a entero de forma estricta. Devuelve null si no es entero. */
export function toStrictInt(v: unknown): number | null {
  if (typeof v === 'number') return Number.isInteger(v) ? v : null;
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) {
    const n = Number(v.trim());
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

export function toNumberOr(v: unknown, fallback: number): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return fallback;
}

/**
 * MariaDB declara como JSON las columnas `LONGTEXT CHECK (JSON_VALID(col))` y mysql2 las devuelve ya parseadas;
 * otras columnas JSON llegan como texto. Esta función acepta ambos casos.
 */
export function asJson<T = unknown>(v: unknown): T {
  return (typeof v === 'string' ? JSON.parse(v) : v) as T;
}

/** Serializa de forma estable un valor JSON que puede llegar como texto u objeto. */
export function jsonText(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  return typeof v === 'string' ? v : JSON.stringify(v);
}
