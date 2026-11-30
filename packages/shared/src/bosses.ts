import { toStrictInt } from './json.js';

/**
 * Detección de jefes de facción.
 *
 * Regla (obligatoria): jefe = jugador cuyo grado es EXACTAMENTE el máximo `job_grades.grade`
 * definido para su trabajo. No se usan etiquetas ("boss", "jefe"...) en ninguna parte.
 * Se aplica al trabajo principal (job/job_grade) y secundario (job2/job2_grade).
 * Los trabajos fuera de servicio solo se asocian al trabajo base si existe una
 * configuración verificada (`intranet_job_settings.off_duty_of`).
 */
export interface JobSetting {
  isOrganization: boolean;
  offDutyOf: string | null;
}

export interface CharacterJobs {
  identifier: string;
  firstname: string | null;
  lastname: string | null;
  job: string | null;
  job_grade: unknown;
  job2: string | null;
  job2_grade: unknown;
  online?: boolean;
}

export interface FactionBoss {
  identifier: string;
  name: string;
  grade: number;
  slot: 'job' | 'job2';
  viaOffDuty: string | null;
  online: boolean;
}

export interface FactionBossResult {
  job: string;
  maxGrade: number;
  bosses: FactionBoss[];
  vacant: boolean;
}

export function resolveBaseJob(job: string, settings: ReadonlyMap<string, JobSetting>): string {
  const s = settings.get(job);
  return s?.offDutyOf ? s.offDutyOf : job;
}

export function computeFactionBosses(
  maxGrades: ReadonlyMap<string, number>,
  characters: readonly CharacterJobs[],
  settings: ReadonlyMap<string, JobSetting>,
): FactionBossResult[] {
  const results = new Map<string, FactionBossResult>();
  for (const [job, maxGrade] of maxGrades) {
    const s = settings.get(job);
    if (!s || !s.isOrganization || s.offDutyOf) continue; // civiles y alias off-duty no son organizaciones
    results.set(job, { job, maxGrade, bosses: [], vacant: true });
  }
  for (const c of characters) {
    for (const slot of ['job', 'job2'] as const) {
      const rawJob = c[slot];
      if (!rawJob) continue;
      const grade = toStrictInt(slot === 'job' ? c.job_grade : c.job2_grade);
      if (grade === null) continue;
      const base = resolveBaseJob(rawJob, settings);
      const r = results.get(base);
      if (!r || grade !== r.maxGrade) continue;
      if (r.bosses.some((b) => b.identifier === c.identifier)) continue;
      r.bosses.push({
        identifier: c.identifier,
        name: [c.firstname, c.lastname].filter(Boolean).join(' ') || c.identifier,
        grade,
        slot,
        viaOffDuty: base !== rawJob ? rawJob : null,
        online: Boolean(c.online),
      });
      r.vacant = false;
    }
  }
  return [...results.values()].sort((a, b) => a.job.localeCompare(b.job));
}

/** Construye el mapa job -> grado máximo a partir de filas de job_grades (tolera duplicados). */
export function buildMaxGrades(rows: readonly { job_name: string | null; grade: unknown }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    if (!r.job_name) continue;
    const g = toStrictInt(r.grade);
    if (g === null) continue;
    const cur = m.get(r.job_name);
    if (cur === undefined || g > cur) m.set(r.job_name, g);
  }
  return m;
}
