import { queryList } from '@intranet/database';
import type { AppContext } from './context.js';

export interface ItemDef { name: string; label: string; weight: number | null; description: string | null; rarity: string | null; image: string | null; source: 'ox_inventory' | 'items' }

/**
 * Definiciones de objetos: prioriza el catálogo informado por ox_inventory (bridge) y, si no existe,
 * la tabla legacy `items` (ESX). Las claves se comparan en minúsculas (ox usa WEAPON_* en mayúsculas).
 */
export async function loadItemCatalog(ctx: AppContext, names: readonly string[]): Promise<Map<string, ItemDef>> {
  const wanted = [...new Set(names.map((n) => n.toLowerCase()))];
  const out = new Map<string, ItemDef>();
  if (!wanted.length) return out;
  const ox = await queryList<{ name: string; label: string; weight: number | null; description: string | null; rarity: string | null; image: string | null }>(
    ctx.db.intranet, 'SELECT name, label, weight, description, rarity, image FROM intranet_item_catalog WHERE LOWER(name) IN (?)', [wanted]);
  for (const i of ox) out.set(i.name.toLowerCase(), { ...i, source: 'ox_inventory' });
  const missing = wanted.filter((n) => !out.has(n));
  if (missing.length) {
    const legacy = await queryList<{ name: string; label: string; weight: number; rare: number }>(
      ctx.db.fivem, 'SELECT name, label, weight, rare FROM items WHERE LOWER(name) IN (?)', [missing]);
    for (const i of legacy) out.set(i.name.toLowerCase(), { name: i.name, label: i.label, weight: i.weight, description: null, rarity: Number(i.rare) === 1 ? 'rare' : null, image: null, source: 'items' });
  }
  return out;
}
