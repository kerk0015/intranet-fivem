import { query } from '@intranet/database';
import { safeJsonParse } from '@intranet/shared';
import type { AppContext } from './context.js';

const CACHE_KEY = 'settings:all';

export async function getSettings(ctx: AppContext): Promise<Record<string, unknown>> {
  const cached = await ctx.kv.get(CACHE_KEY);
  if (cached) return JSON.parse(cached) as Record<string, unknown>;
  const rows = await query<{ key: string; value: string }>(ctx.db.intranet, 'SELECT `key`, value FROM intranet_settings');
  const out: Record<string, unknown> = {};
  for (const r of rows) {
    const p = safeJsonParse(r.value);
    out[r.key] = p.ok ? p.value : null;
  }
  await ctx.kv.set(CACHE_KEY, JSON.stringify(out), 30);
  return out;
}

export async function getNumberSetting(ctx: AppContext, key: string, fallback: number): Promise<number> {
  const v = (await getSettings(ctx))[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export async function invalidateSettings(ctx: AppContext): Promise<void> {
  await ctx.kv.del(CACHE_KEY);
}
