import { query } from '@intranet/database';
import {
  analyzeMafia, buildMaxGrades, safeJsonParse, toStrictInt, type JobSetting, type MafiaInconsistency, type MafiaMember, type MafiaSource,
} from '@intranet/shared';
import type { AppContext } from './context.js';

export interface JobInfo {
  name: string;
  label: string;
  whitelisted: boolean;
  maxGrade: number | null;
  gradeCount: number;
}

export interface JobSettingRow extends JobSetting {
  jobName: string;
  category: string;
  logoUrl: string | null;
  active: boolean;
  configured: boolean;
}

/**
 * Catálogo de trabajos. La tabla `jobs` del dump NO tiene clave primaria y contiene duplicados
 * (p.ej. "police" aparece varias veces), por eso se agrupa por nombre.
 */
export async function loadJobCatalog(ctx: AppContext): Promise<JobInfo[]> {
  const cached = await ctx.kv.get('cache:jobs');
  if (cached) return JSON.parse(cached) as JobInfo[];
  const jobs = await query<{ name: string; label: string | null; whitelisted: number }>(ctx.db.fivem,
    'SELECT name, MAX(label) AS label, MAX(whitelisted) AS whitelisted FROM jobs WHERE name IS NOT NULL GROUP BY name ORDER BY name');
  const grades = await query<{ job_name: string; max_grade: number; cnt: number }>(ctx.db.fivem,
    'SELECT job_name, MAX(grade) AS max_grade, COUNT(DISTINCT grade) AS cnt FROM job_grades WHERE job_name IS NOT NULL GROUP BY job_name');
  const g = new Map(grades.map((r) => [r.job_name, r]));
  const out = jobs.map((j) => ({
    name: j.name, label: j.label || j.name, whitelisted: Number(j.whitelisted) === 1,
    maxGrade: g.has(j.name) ? Number(g.get(j.name)!.max_grade) : null, gradeCount: g.has(j.name) ? Number(g.get(j.name)!.cnt) : 0,
  }));
  await ctx.kv.set('cache:jobs', JSON.stringify(out), 60);
  return out;
}

export async function loadMaxGrades(ctx: AppContext): Promise<Map<string, number>> {
  const rows = await query<{ job_name: string; grade: number }>(ctx.db.fivem, 'SELECT job_name, MAX(grade) AS grade FROM job_grades WHERE job_name IS NOT NULL GROUP BY job_name');
  return buildMaxGrades(rows);
}

export async function loadJobSettings(ctx: AppContext): Promise<Map<string, JobSettingRow>> {
  const rows = await query<{ job_name: string; category: string; is_organization: number; off_duty_of: string | null; logo_url: string | null; active: number }>(
    ctx.db.intranet, 'SELECT job_name, category, is_organization, off_duty_of, logo_url, active FROM intranet_job_settings');
  return new Map(rows.map((r) => [r.job_name, {
    jobName: r.job_name, category: r.category, isOrganization: r.is_organization === 1, offDutyOf: r.off_duty_of,
    logoUrl: r.logo_url, active: r.active === 1, configured: true,
  }]));
}

/** Sugerencia (NO aplicada) de alias fuera de servicio: "offpolice" -> "police" si ambos existen. */
export function suggestOffDuty(jobNames: readonly string[]): Map<string, string> {
  const set = new Set(jobNames);
  const out = new Map<string, string>();
  for (const j of jobNames) if (j.startsWith('off') && set.has(j.slice(3))) out.set(j, j.slice(3));
  return out;
}

// ── Mafias ────────────────────────────────────────────────────────────────────────────

export interface MafiaRecord {
  source: MafiaSource;
  id: number;
  name: string;
  displayName: string;
  level: number | null;
  expirationDate: string | null;
  expired: boolean;
  discordRole: string | null;
  jefeId: string | null;
  strike: string | null;
  extraSlots: number | null;
  vehicleList: string[];
  members: MafiaMember[];
  bosses: MafiaMember[];
  inconsistencies: MafiaInconsistency[];
  hasMembersInventoryColumn: boolean;
}

/** Determina qué sistemas de mafias existen y tienen datos (detección del sistema activo). */
export async function detectMafiaSystems(ctx: AppContext): Promise<{ source: MafiaSource; exists: boolean; rows: number }[]> {
  const sources: MafiaSource[] = ['mrv_mafias', 'bm_mafias', 'arg_mafias'];
  const existing = await query<{ t: string }>(ctx.db.fivem,
    "SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('mrv_mafias','bm_mafias','arg_mafias')");
  const names = new Set(existing.map((e) => e.t));
  const out = [];
  for (const s of sources) {
    if (!names.has(s)) { out.push({ source: s, exists: false, rows: 0 }); continue; }
    const r = await query<{ c: number }>(ctx.db.fivem, `SELECT COUNT(*) AS c FROM \`${s}\``);
    out.push({ source: s, exists: true, rows: Number(r[0]?.c ?? 0) });
  }
  return out;
}

function toIsoDate(v: unknown): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) || d.getFullYear() < 2000 ? null : d.toISOString();
}

/**
 * Adaptadores independientes por sistema. Cada columna se lee SOLO en la tabla donde existe:
 *  - mrv_mafias: metadata, level, expiration_date, jefe_id, strike, extra_slots, discord_ids
 *  - bm_mafias:  metadata, level, codes, discordRole, nombre, expiration_date (DATE)
 *  - arg_mafias: metadata, level, codes, discordRole, nombre, expiration_date, inventory_members, inventory_boss
 */
export async function loadMafias(ctx: AppContext): Promise<MafiaRecord[]> {
  const cached = await ctx.kv.get('cache:mafias');
  if (cached) return JSON.parse(cached) as MafiaRecord[];
  const systems = await detectMafiaSystems(ctx);
  const out: MafiaRecord[] = [];
  const now = Date.now();
  const vehicles = (meta: unknown) => {
    const p = safeJsonParse<Record<string, unknown>>(meta);
    const v = p.ok && p.value && typeof p.value === 'object' ? (p.value as Record<string, unknown>)['vehicleList'] : null;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  };
  for (const sys of systems.filter((s) => s.exists && s.rows > 0)) {
    if (sys.source === 'mrv_mafias') {
      const rows = await query<{ id: number; name: string; metadata: string; level: number | null; expiration_date: Date | null; jefe_id: string | null; strike: string | null; extra_slots: number | null; discord_ids: string | null }>(
        ctx.db.fivem, 'SELECT id, name, metadata, level, expiration_date, jefe_id, strike, extra_slots, discord_ids FROM mrv_mafias ORDER BY name');
      for (const r of rows) {
        const a = analyzeMafia({ metadata: r.metadata, jefeId: r.jefe_id, discordIds: r.discord_ids });
        const exp = toIsoDate(r.expiration_date);
        out.push({
          source: 'mrv_mafias', id: Number(r.id), name: r.name, displayName: r.name, level: toStrictInt(r.level), expirationDate: exp,
          expired: exp ? new Date(exp).getTime() < now : false, discordRole: null, jefeId: r.jefe_id, strike: r.strike,
          extraSlots: toStrictInt(r.extra_slots), vehicleList: vehicles(r.metadata), ...a, hasMembersInventoryColumn: false,
        });
      }
    } else {
      const isArg = sys.source === 'arg_mafias';
      const rows = await query<{ id: number; name: string; metadata: string; level: number | null; expiration_date: Date | null; discordRole: string; nombre: string | null }>(
        ctx.db.fivem, `SELECT id, name, metadata, level, expiration_date, discordRole, nombre FROM \`${sys.source}\` ORDER BY name`);
      for (const r of rows) {
        const a = analyzeMafia({ metadata: r.metadata });
        const exp = toIsoDate(r.expiration_date);
        out.push({
          source: sys.source, id: Number(r.id), name: r.name, displayName: r.nombre || r.name, level: toStrictInt(r.level), expirationDate: exp,
          expired: exp ? new Date(exp).getTime() < now : false, discordRole: r.discordRole || null, jefeId: null, strike: null, extraSlots: null,
          vehicleList: vehicles(r.metadata), ...a, hasMembersInventoryColumn: isArg,
        });
      }
    }
  }
  await ctx.kv.set('cache:mafias', JSON.stringify(out), 30);
  return out;
}

/** Índice identifier -> mafias a las que pertenece. */
export function mafiaIndex(mafias: readonly MafiaRecord[]): Map<string, { source: MafiaSource; id: number; name: string; role: MafiaMember['role']; rank: number | null }[]> {
  const idx = new Map<string, { source: MafiaSource; id: number; name: string; role: MafiaMember['role']; rank: number | null }[]>();
  for (const m of mafias) for (const mem of m.members) {
    if (!mem.identifier) continue;
    const list = idx.get(mem.identifier) ?? [];
    list.push({ source: m.source, id: m.id, name: m.displayName, role: mem.role, rank: mem.rank });
    idx.set(mem.identifier, list);
  }
  return idx;
}
