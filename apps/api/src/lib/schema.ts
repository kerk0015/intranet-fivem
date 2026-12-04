import { query } from '@intranet/database';
import type { AppContext } from './context.js';

/**
 * Tablas existentes en la base de FiveM. Los recursos del servidor crean y retiran tablas
 * (p. ej. `tickets`, `sanctions` o `staff_bitacora` pueden no existir): cada módulo que lee una tabla
 * opcional comprueba su existencia y, si falta, devuelve `null` con el motivo en lugar de fallar.
 */
const TTL_MS = 60_000;
const cache = new WeakMap<object, { at: number; tables: Set<string> }>();

export async function fivemTables(ctx: AppContext): Promise<Set<string>> {
  const hit = cache.get(ctx.db.fivem);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.tables;
  const rows = await query<{ t: string }>(ctx.db.fivem, 'SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE()');
  const tables = new Set(rows.map((r) => String(r.t)));
  cache.set(ctx.db.fivem, { at: Date.now(), tables });
  return tables;
}

export async function hasFivemTable(ctx: AppContext, ...names: string[]): Promise<boolean> {
  const t = await fivemTables(ctx);
  return names.every((n) => t.has(n));
}

/** Motivo estándar cuando falta una tabla de origen. */
export const missingTableReason = (table: string) => `La tabla «${table}» no existe en la base de datos de FiveM.`;

/** Invalida la caché (pruebas o tras migraciones). */
export function resetSchemaCache(ctx: AppContext): void {
  cache.delete(ctx.db.fivem);
}
