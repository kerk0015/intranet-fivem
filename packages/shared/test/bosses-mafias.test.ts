import { describe, expect, it } from 'vitest';
import { buildMaxGrades, computeFactionBosses, type JobSetting } from '../src/bosses';
import { analyzeMafia, parseMafiaMembers, roleFromRank } from '../src/mafias';

const settings = new Map<string, JobSetting>([
  ['police', { isOrganization: true, offDutyOf: null }],
  ['offpolice', { isOrganization: false, offDutyOf: 'police' }],
  ['ambulance', { isOrganization: true, offDutyOf: null }],
  ['mechanic', { isOrganization: true, offDutyOf: null }],
  ['unemployed', { isOrganization: false, offDutyOf: null }],
]);
const ch = (identifier: string, job: string, job_grade: unknown, job2 = 'unemployed', job2_grade: unknown = '0') => ({ identifier, firstname: identifier, lastname: null, job, job_grade, job2, job2_grade });

describe('jefes de facción: grado numérico máximo de job_grades', () => {
  const max = buildMaxGrades([
    { job_name: 'police', grade: 0 }, { job_name: 'police', grade: 15 }, { job_name: 'police', grade: 15 }, { job_name: 'police', grade: 30 },
    { job_name: 'ambulance', grade: 16 }, { job_name: 'mechanic', grade: '15' }, { job_name: 'unemployed', grade: 0 }, { job_name: null, grade: 99 },
  ]);
  it('construye máximos tolerando duplicados y strings', () => {
    expect(max.get('police')).toBe(30);
    expect(max.get('mechanic')).toBe(15);
  });
  it('solo el grado máximo exacto es jefe (15 no es jefe si el máximo es 30)', () => {
    const r = computeFactionBosses(max, [ch('a', 'police', 30), ch('b', 'police', 15), ch('c', 'police', 29)], settings);
    expect(r.find((x) => x.job === 'police')!.bosses.map((b) => b.identifier)).toEqual(['a']);
  });
  it('muestra todos los que comparten el grado máximo', () => {
    const r = computeFactionBosses(max, [ch('a', 'police', 30), ch('b', 'police', 30)], settings);
    expect(r.find((x) => x.job === 'police')!.bosses).toHaveLength(2);
  });
  it('aplica la regla al trabajo secundario (job2_grade es VARCHAR)', () => {
    const r = computeFactionBosses(max, [ch('a', 'unemployed', 0, 'mechanic', '15')], settings);
    expect(r.find((x) => x.job === 'mechanic')!.bosses[0]).toMatchObject({ identifier: 'a', slot: 'job2' });
  });
  it('contempla alias fuera de servicio verificados', () => {
    const r = computeFactionBosses(max, [ch('a', 'offpolice', 30)], settings);
    expect(r.find((x) => x.job === 'police')!.bosses[0]).toMatchObject({ identifier: 'a', viaOffDuty: 'offpolice' });
  });
  it('jefatura vacante cuando nadie tiene el grado máximo', () => {
    expect(computeFactionBosses(max, [ch('a', 'ambulance', 15)], settings).find((x) => x.job === 'ambulance')).toMatchObject({ vacant: true, bosses: [] });
  });
  it('excluye trabajos civiles y no clasificados', () => {
    const r = computeFactionBosses(max, [ch('a', 'unemployed', 0)], settings);
    expect(r.map((x) => x.job)).not.toContain('unemployed');
    expect(computeFactionBosses(max, [], new Map()).length).toBe(0);
  });
  it('ignora grados no numéricos sin fallar', () => {
    const r = computeFactionBosses(max, [ch('a', 'police', 'abc'), ch('b', 'police', null)], settings);
    expect(r.find((x) => x.job === 'police')!.vacant).toBe(true);
  });
});

describe('jefes de mafia: rank === 1 (nunca MAX(rank) ni level)', () => {
  const meta = JSON.stringify({ members: {
    '79857758e235d9343679b7bfbd4c3dd6dab4c6ca': { rank: 0, name: 'santi' },
    '75311b480eff42f1da5769f3198d75868d449fdb': { rank: 1, name: 'jefe' },
    '5cd45797dbcda79201e7d4b015ca989e7f6d1d57': { rank: 3, name: 'raro' },
  } });
  it('roles por rank', () => {
    expect(roleFromRank(1)).toBe('boss');
    expect(roleFromRank(0)).toBe('member');
    expect(roleFromRank(5)).toBe('unverified');
    expect(roleFromRank(null)).toBe('unverified');
  });
  it('rank 3 NO es jefe aunque sea el máximo', () => {
    const a = analyzeMafia({ metadata: meta });
    expect(a.bosses.map((b) => b.name)).toEqual(['jefe']);
    expect(a.inconsistencies.some((i) => i.code === 'UNKNOWN_RANK')).toBe(true);
  });
  it('jefe_id solo se contrasta y reporta inconsistencias', () => {
    expect(analyzeMafia({ metadata: meta, jefeId: '75311b480eff42f1da5769f3198d75868d449fdb' }).inconsistencies.some((i) => i.code === 'JEFE_ID_MISMATCH')).toBe(false);
    const bad = analyzeMafia({ metadata: meta, jefeId: '79857758e235d9343679b7bfbd4c3dd6dab4c6ca' });
    expect(bad.bosses.map((b) => b.name)).toEqual(['jefe']);
    expect(bad.inconsistencies.some((i) => i.code === 'JEFE_ID_MISMATCH')).toBe(true);
  });
  it('detecta claves de integrante inválidas (caso real: clave "6")', () => {
    const r = parseMafiaMembers('{"members":{"6":{"rank":1,"name":"chona"}}}');
    expect(r.members[0]).toMatchObject({ identifier: null, keyIsValidIdentifier: false, role: 'boss' });
  });
  it('sin integrantes con rank 1 => sin jefe; JSON inválido no lanza', () => {
    expect(analyzeMafia({ metadata: '{"members":{}}' }).bosses).toHaveLength(0);
    expect(analyzeMafia({ metadata: '{no json' }).inconsistencies[0]?.code).toBe('INVALID_METADATA');
    expect(analyzeMafia({ metadata: null }).members).toHaveLength(0);
  });
  it('admite members como array y contrasta discord_ids', () => {
    const r = analyzeMafia({ metadata: '{"members":[{"identifier":"license:75311b480eff42f1da5769f3198d75868d449fdb","rank":1,"name":"x"}]}', discordIds: '{"123":{"name":"x","rank":0}}' });
    expect(r.bosses[0]?.identifier).toBe('75311b480eff42f1da5769f3198d75868d449fdb');
    expect(r.inconsistencies.some((i) => i.code === 'DISCORD_RANK_MISMATCH')).toBe(true);
  });
});
