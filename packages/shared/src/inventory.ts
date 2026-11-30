import { isRecord, safeJsonParse, toNumberOr, toStrictInt } from './json.js';

/**
 * Formato de inventario activo: ox_inventory (verificado en `users.inventory`:
 * [{"slot":1,"name":"WEAPON_SMG","count":1,"metadata":{"serial":..,"durability":..,"ammo":..,"components":[..]}}]).
 * `users.loadout` (ESX legacy) y las tablas `inventory_*` de otros recursos se tratan como
 * fuentes separadas y nunca se combinan con ox_inventory.
 */
export interface InventoryItem {
  slot: number | null;
  name: string;
  count: number;
  metadata: Record<string, unknown>;
  isWeapon: boolean;
}

export interface WeaponInfo {
  name: string;
  slot: number | null;
  ammo: number | null;
  components: string[];
  durability: number | null;
  serial: string | null;
  registered: string | null;
}

const HIDDEN_METADATA_KEYS = new Set(['password', 'pin', 'token', 'pincode', 'code']);

export function parseOxInventory(raw: unknown): { items: InventoryItem[]; valid: boolean } {
  const p = safeJsonParse<unknown>(raw);
  if (!p.ok) return { items: [], valid: raw === null || raw === undefined || raw === '' };
  let list: unknown[];
  if (Array.isArray(p.value)) list = p.value;
  else if (isRecord(p.value)) list = Object.entries(p.value).map(([k, v]) => (isRecord(v) ? { slot: v['slot'] ?? k, ...v } : v));
  else return { items: [], valid: false };
  const items: InventoryItem[] = [];
  for (const entry of list) {
    if (!isRecord(entry) || typeof entry['name'] !== 'string') continue;
    const metadata = isRecord(entry['metadata']) ? sanitizeMetadata(entry['metadata']) : {};
    const name = entry['name'];
    items.push({
      slot: toStrictInt(entry['slot']),
      name,
      count: Math.max(0, Math.trunc(toNumberOr(entry['count'] ?? entry['amount'], 0))),
      metadata,
      isWeapon: /^weapon_/i.test(name),
    });
  }
  items.sort((a, b) => (a.slot ?? 9999) - (b.slot ?? 9999));
  return { items, valid: true };
}

export function sanitizeMetadata(m: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(m)) if (!HIDDEN_METADATA_KEYS.has(k.toLowerCase())) out[k] = v;
  return out;
}

export function extractWeapons(items: readonly InventoryItem[]): WeaponInfo[] {
  return items
    .filter((i) => i.isWeapon)
    .map((i) => ({
      name: i.name,
      slot: i.slot,
      ammo: toStrictInt(i.metadata['ammo']),
      components: Array.isArray(i.metadata['components']) ? i.metadata['components'].filter((c): c is string => typeof c === 'string') : [],
      durability: typeof i.metadata['durability'] === 'number' ? i.metadata['durability'] : null,
      serial: typeof i.metadata['serial'] === 'string' ? i.metadata['serial'] : null,
      registered: typeof i.metadata['registered'] === 'string' ? i.metadata['registered'] : null,
    }));
}

export interface EsxAccounts {
  money: number | null;
  bank: number | null;
  black_money: number | null;
  extra: Record<string, number>;
}

/** `users.accounts`: {"money":0,"bank":500000,"black_money":0,"vip":0} */
export function parseEsxAccounts(raw: unknown): EsxAccounts {
  const p = safeJsonParse<unknown>(raw);
  const out: EsxAccounts = { money: null, bank: null, black_money: null, extra: {} };
  if (!p.ok || !isRecord(p.value)) return out;
  for (const [k, v] of Object.entries(p.value)) {
    const n = typeof v === 'number' ? v : Number.NaN;
    if (!Number.isFinite(n)) continue;
    if (k === 'money' || k === 'bank' || k === 'black_money') out[k] = n;
    else out.extra[k] = n;
  }
  return out;
}

export interface EsxStatus {
  name: string;
  percent: number;
}

/** `users.status` (esx_status): [{"name":"hunger","percent":34.9,"val":611200}, ...] */
export function parseEsxStatus(raw: unknown): EsxStatus[] {
  const p = safeJsonParse<unknown>(raw);
  if (!p.ok || !Array.isArray(p.value)) return [];
  return p.value
    .filter(isRecord)
    .filter((s) => typeof s['name'] === 'string')
    .map((s) => {
      const percent = typeof s['percent'] === 'number' ? s['percent'] : typeof s['val'] === 'number' ? s['val'] / 10000 : 0;
      return { name: s['name'] as string, percent: Math.max(0, Math.min(100, percent)) };
    });
}

/** `users.warns`: array JSON. Se normaliza sin asumir estructura. */
export function parseWarns(raw: unknown): Record<string, unknown>[] {
  const p = safeJsonParse<unknown>(raw);
  if (!p.ok || !Array.isArray(p.value)) return [];
  return p.value.map((w) => (isRecord(w) ? w : { value: w }));
}
