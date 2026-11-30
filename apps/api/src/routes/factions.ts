import { execute, query, queryList, queryOne } from '@intranet/database';
import { JOB_CATEGORIES, computeFactionBosses, reasonSchema, type CharacterJobs } from '@intranet/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { badRequest, notFound } from '../lib/errors.js';
import { audit } from '../lib/http.js';
import { getLivePlayers } from '../lib/live.js';
import { loadJobCatalog, loadJobSettings, loadMaxGrades, suggestOffDuty } from '../lib/org.js';

const jobParam = z.object({ job: z.string().regex(/^[A-Za-z0-9_]{1,64}$/) });

/**
 * Facciones y empresas: se obtienen de `jobs`/`job_grades` y se clasifican con `intranet_job_settings`
 * (configuración administrativa). No hay facciones escritas en el código.
 */
const factionsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { ctx } = app;

  async function memberCounts(): Promise<Map<string, { total: number; ids: string[] }>> {
    const rows = await query<{ job: string; identifier: string }>(ctx.db.fivem,
      `SELECT job, identifier FROM users WHERE job IS NOT NULL UNION ALL SELECT job2, identifier FROM users WHERE job2 IS NOT NULL AND job2 <> 'unemployed'`);
    const m = new Map<string, { total: number; ids: string[] }>();
    for (const r of rows) {
      const e = m.get(r.job) ?? { total: 0, ids: [] };
      if (!e.ids.includes(r.identifier)) { e.total++; e.ids.push(r.identifier); }
      m.set(r.job, e);
    }
    return m;
  }

  app.get('/', {
    config: { permission: 'factions.view' },
    schema: { tags: ['factions'], querystring: z.object({ category: z.enum([...JOB_CATEGORIES, 'unclassified']).optional(), organizationsOnly: z.enum(['true', 'false']).optional() }) },
  }, async (req) => {
    const [jobs, settings, counts, live] = await Promise.all([loadJobCatalog(ctx), loadJobSettings(ctx), memberCounts(), getLivePlayers(ctx)]);
    const accounts = await query<{ account_name: string; money: string }>(ctx.db.fivem,
      "SELECT account_name, MAX(money) AS money FROM addon_account_data WHERE owner IS NULL AND account_name LIKE 'society\\_%' GROUP BY account_name");
    const acc = new Map(accounts.map((a) => [a.account_name.replace(/^society_/, ''), Number(a.money)]));
    const suggestions = suggestOffDuty(jobs.map((j) => j.name));
    const liveByJob = new Map<string, number>();
    for (const p of live ?? []) for (const j of [p.job, p.job2]) if (j) liveByJob.set(j, (liveByJob.get(j) ?? 0) + 1);
    let items = jobs.map((j) => {
      const s = settings.get(j.name);
      return {
        name: j.name, label: j.label, whitelisted: j.whitelisted, maxGrade: j.maxGrade, gradeCount: j.gradeCount,
        category: s?.category ?? null, isOrganization: s?.isOrganization ?? false, offDutyOf: s?.offDutyOf ?? null,
        suggestedOffDutyOf: s ? null : (suggestions.get(j.name) ?? null), logoUrl: s?.logoUrl ?? null, active: s?.active ?? true,
        configured: Boolean(s), members: counts.get(j.name)?.total ?? 0, online: live ? (liveByJob.get(j.name) ?? 0) : null,
        societyMoney: acc.get(j.name) ?? null,
      };
    });
    if (req.query.category === 'unclassified') items = items.filter((i) => !i.configured);
    else if (req.query.category) items = items.filter((i) => i.category === req.query.category);
    if (req.query.organizationsOnly === 'true') items = items.filter((i) => i.isOrganization && !i.offDutyOf);
    return { items, liveAvailable: Boolean(live) };
  });

  app.get('/bosses', { config: { permission: 'factions.view' }, schema: { tags: ['factions'], summary: 'Jefes de facciones (grado máximo de job_grades)' } }, async () => {
    const [maxGrades, settings, jobs, live] = await Promise.all([loadMaxGrades(ctx), loadJobSettings(ctx), loadJobCatalog(ctx), getLivePlayers(ctx)]);
    if (!settings.size) return { items: [], configured: false, liveAvailable: Boolean(live) };
    // Solo se leen los personajes cuyo trabajo es una organización (o su alias fuera de servicio).
    const relevant = [...settings.values()].filter((s) => s.isOrganization || s.offDutyOf).map((s) => s.jobName);
    const chars = relevant.length ? await queryList<CharacterJobs>(ctx.db.fivem,
      'SELECT identifier, firstname, lastname, job, job_grade, job2, job2_grade FROM users WHERE job IN (?) OR job2 IN (?)', [relevant, relevant]) : [];
    const onlineSet = new Set((live ?? []).map((p) => p.identifier));
    const result = computeFactionBosses(maxGrades, chars.map((c) => ({ ...c, online: onlineSet.has(c.identifier) })), settings);
    const labels = new Map(jobs.map((j) => [j.name, j.label]));
    const gradeLabels = await query<{ job_name: string; grade: number; label: string }>(ctx.db.fivem,
      'SELECT g.job_name, g.grade, MAX(g.label) AS label FROM job_grades g JOIN (SELECT job_name, MAX(grade) AS mg FROM job_grades GROUP BY job_name) m ON m.job_name = g.job_name AND m.mg = g.grade GROUP BY g.job_name, g.grade');
    const gl = new Map(gradeLabels.map((g) => [g.job_name, g.label]));
    return {
      configured: true, liveAvailable: Boolean(live),
      items: result.map((r) => ({ ...r, label: labels.get(r.job) ?? r.job, category: settings.get(r.job)?.category ?? null, maxGradeLabel: gl.get(r.job) ?? null })),
    };
  });

  app.get('/:job', { config: { permission: 'factions.view' }, schema: { tags: ['factions'], params: jobParam } }, async (req) => {
    const job = req.params.job;
    const info = (await loadJobCatalog(ctx)).find((j) => j.name === job);
    if (!info) throw notFound('Trabajo no encontrado.');
    const setting = (await loadJobSettings(ctx)).get(job) ?? null;
    const grades = await query<{ grade: number; name: string; label: string; salary: number }>(ctx.db.fivem,
      'SELECT grade, MAX(name) AS name, MAX(label) AS label, MAX(salary) AS salary FROM job_grades WHERE job_name = ? GROUP BY grade ORDER BY grade DESC', [job]);
    const aliases = [...(await loadJobSettings(ctx)).values()].filter((s) => s.offDutyOf === job).map((s) => s.jobName);
    const jobsSet = [job, ...aliases];
    const members = await queryList<{ identifier: string; firstname: string | null; lastname: string | null; job: string; job_grade: number; job2: string; job2_grade: string }>(ctx.db.fivem,
      'SELECT identifier, firstname, lastname, job, job_grade, job2, job2_grade FROM users WHERE job IN (?) OR job2 IN (?) ORDER BY job_grade DESC LIMIT 1000', [jobsSet, jobsSet]);
    const live = await getLivePlayers(ctx);
    const onlineSet = new Set((live ?? []).map((p) => p.identifier));
    const society = await queryOne<{ money: string }>(ctx.db.fivem, 'SELECT MAX(money) AS money FROM addon_account_data WHERE owner IS NULL AND account_name = ?', [`society_${job}`]);
    const vehicles = await query(ctx.db.fivem, 'SELECT plate, type, `stored`, impound, parking, JSON_VALUE(vehicle, \'$.model\') AS model_hash FROM owned_vehicles WHERE job = ? ORDER BY plate', [job]);
    const jobGarage = await query(ctx.db.fivem, 'SELECT g.vehicle_id, g.vehicle, g.plate, g.marker_id FROM jobs_garages g JOIN jobs_data d ON d.id = g.marker_id WHERE d.job_name = ?', [job]);
    const markers = await query(ctx.db.fivem, 'SELECT id, type, label, min_grade FROM jobs_data WHERE job_name = ? ORDER BY type', [job]);
    const history = await query(ctx.db.intranet, "SELECT uuid, actor_label, action, reason, created_at FROM intranet_audit_logs WHERE module = 'factions' AND entity_id = ? ORDER BY id DESC LIMIT 50", [job]);
    const maxGrade = grades[0]?.grade ?? null;
    return {
      ...info, setting, offDutyAliases: aliases,
      grades: grades.map((g) => ({ ...g, members: members.filter((m) => (m.job === job || aliases.includes(m.job)) && Number(m.job_grade) === Number(g.grade)).length })),
      members: members.map((m) => {
        const slot = jobsSet.includes(m.job) ? 'job' : 'job2';
        const grade = slot === 'job' ? Number(m.job_grade) : Number.parseInt(m.job2_grade, 10);
        return { identifier: m.identifier, name: [m.firstname, m.lastname].filter(Boolean).join(' '), slot, grade, offDuty: aliases.includes(slot === 'job' ? m.job : m.job2), isBoss: maxGrade !== null && grade === Number(maxGrade), online: live ? onlineSet.has(m.identifier) : null };
      }),
      societyAccount: society?.money !== null && society?.money !== undefined ? { name: `society_${job}`, money: Number(society.money) } : null,
      vehicles, jobGarage, markers, history, liveAvailable: Boolean(live),
    };
  });

  app.put('/:job/settings', {
    config: { permission: 'factions.manage' },
    schema: {
      tags: ['factions'], params: jobParam,
      body: z.object({
        category: z.enum(JOB_CATEGORIES), isOrganization: z.boolean(), offDutyOf: z.string().regex(/^[A-Za-z0-9_]{1,64}$/).nullable(),
        logoUrl: z.string().url().startsWith('https://').max(255).nullable(), active: z.boolean(), notes: z.string().max(500).nullable(), reason: reasonSchema,
      }),
    },
  }, async (req) => {
    const { job } = req.params;
    const jobs = await loadJobCatalog(ctx);
    if (!jobs.some((j) => j.name === job)) throw notFound('Trabajo no encontrado.');
    if (req.body.offDutyOf && (req.body.offDutyOf === job || !jobs.some((j) => j.name === req.body.offDutyOf))) throw badRequest('El trabajo base indicado no existe.');
    const before = await queryOne(ctx.db.intranet, 'SELECT * FROM intranet_job_settings WHERE job_name = ?', [job]);
    await execute(ctx.db.intranet,
      `INSERT INTO intranet_job_settings (job_name, category, is_organization, off_duty_of, logo_url, active, notes, updated_by) VALUES (?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE category=VALUES(category), is_organization=VALUES(is_organization), off_duty_of=VALUES(off_duty_of), logo_url=VALUES(logo_url), active=VALUES(active), notes=VALUES(notes), updated_by=VALUES(updated_by)`,
      [job, req.body.category, req.body.isOrganization ? 1 : 0, req.body.offDutyOf, req.body.logoUrl, req.body.active ? 1 : 0, req.body.notes, req.principal!.userId]);
    await audit(req, { action: 'faction.settings_update', module: 'factions', entityType: 'job', entityId: job, reason: req.body.reason, before, after: { ...req.body, reason: undefined } });
    return { ok: true };
  });
};

export default factionsRoutes;
