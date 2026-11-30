import { query } from '@intranet/database';
import { joaat } from '@intranet/shared';
import type { AppContext } from './context.js';

export interface VehicleModel { model: string; name: string; price: number; category: string | null; categoryLabel: string | null }

/** Catálogo `vehicles` indexado por hash joaat del modelo (owned_vehicles guarda solo el hash). */
export async function loadVehicleModels(ctx: AppContext): Promise<Map<number, VehicleModel>> {
  const cached = await ctx.kv.get('cache:vehicle_models');
  const rows: VehicleModel[] = cached ? JSON.parse(cached) as VehicleModel[] : await query<VehicleModel>(ctx.db.fivem,
    `SELECT v.model, MAX(v.name) AS name, MAX(v.price) AS price, MAX(v.category) AS category, MAX(c.label) AS categoryLabel
       FROM vehicles v LEFT JOIN vehicle_categories c ON c.name = v.category GROUP BY v.model`);
  if (!cached) await ctx.kv.set('cache:vehicle_models', JSON.stringify(rows), 300);
  return new Map(rows.map((r) => [joaat(r.model), r]));
}
