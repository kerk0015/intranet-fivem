import { describe, expect, it } from 'vitest';
import { canonicalGrade, gradeLabel } from '../src/grades';
import { checkStaffAction } from '../src/hierarchy';
import { CEO_ONLY_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS, resolvePermissions } from '../src/permissions';
import { filterNavigation } from '../src/navigation';

describe('grados (bm_admin_users.grade)', () => {
  it('mapea grados no canónicos al inferior (99 del dump -> COO, nunca CEO)', () => {
    expect(canonicalGrade(99)).toBe(90);
    expect(canonicalGrade(100)).toBe(100);
    expect(canonicalGrade(49)).toBe(30);
    expect(canonicalGrade(10)).toBe(0);
    expect(canonicalGrade('abc')).toBe(0);
    expect(gradeLabel(80)).toBe('Head Staff');
  });
});

describe('RBAC', () => {
  it('grado 0 no tiene permisos aunque haya overrides', () => {
    expect(resolvePermissions({ grade: 0, rolePermissions: ['dashboard.view'], overrides: [{ permission: 'dashboard.view', effect: 'allow' }] }).size).toBe(0);
  });
  it('deny gana a allow y se ignoran permisos desconocidos', () => {
    const p = resolvePermissions({ grade: 50, rolePermissions: ['players.view', 'inexistente.x'], overrides: [{ permission: 'players.view', effect: 'deny' }, { permission: 'staff.view', effect: 'allow' }] });
    expect(p.has('players.view')).toBe(false);
    expect(p.has('staff.view')).toBe(true);
    expect([...p]).not.toContain('inexistente.x');
  });
  it('los permisos exclusivos de CEO se eliminan para cualquier otro grado', () => {
    const p = resolvePermissions({ grade: 90, rolePermissions: [...CEO_ONLY_PERMISSIONS], overrides: [{ permission: 'ceo.panel', effect: 'allow' }] });
    for (const k of CEO_ONLY_PERMISSIONS) expect(p.has(k)).toBe(false);
    expect(resolvePermissions({ grade: 100, rolePermissions: DEFAULT_ROLE_PERMISSIONS[100] }).has('ceo.panel')).toBe(true);
  });
  it('la jerarquía de permisos por defecto es acumulativa', () => {
    for (const p of DEFAULT_ROLE_PERMISSIONS[30]) expect(DEFAULT_ROLE_PERMISSIONS[50]).toContain(p);
    for (const p of DEFAULT_ROLE_PERMISSIONS[80]) expect(DEFAULT_ROLE_PERMISSIONS[90]).toContain(p);
    expect(DEFAULT_ROLE_PERMISSIONS[30]).not.toContain('staff.manage');
  });
  it('la navegación solo muestra secciones permitidas', () => {
    const nav = filterNavigation(new Set(['dashboard.view', 'players.view']));
    expect(nav.flatMap((s) => s.items.map((i) => i.key))).toEqual(['dashboard', 'notifications', 'players', 'characters']);
    expect(nav.some((s) => s.key === 'direction')).toBe(false);
  });
});

describe('protección contra escalamiento de privilegios', () => {
  const ceo = { userId: 1, grade: 100 as const };
  const admin = { userId: 2, grade: 50 as const };
  it('nadie puede modificarse a sí mismo', () => {
    expect(checkStaffAction({ actor: admin, target: { userId: 2, grade: 50, active: true }, action: 'promote', newGrade: 80, activeCeoCount: 1 })).toMatchObject({ allowed: false, code: 'SELF_MODIFICATION' });
  });
  it('no se actúa sobre jerarquía igual o superior', () => {
    expect(checkStaffAction({ actor: admin, target: { userId: 3, grade: 50, active: true }, action: 'warn', activeCeoCount: 1 })).toMatchObject({ allowed: false, code: 'HIERARCHY' });
    expect(checkStaffAction({ actor: admin, target: { userId: 3, grade: 80, active: true }, action: 'demote', newGrade: 30, activeCeoCount: 1 })).toMatchObject({ allowed: false });
  });
  it('no se asigna un grado igual o superior al propio', () => {
    expect(checkStaffAction({ actor: { userId: 4, grade: 80 }, target: { userId: 5, grade: 30, active: true }, action: 'promote', newGrade: 80, activeCeoCount: 1 })).toMatchObject({ allowed: false, code: 'GRADE_ABOVE_ACTOR' });
    expect(checkStaffAction({ actor: { userId: 4, grade: 80 }, target: { userId: 5, grade: 30, active: true }, action: 'promote', newGrade: 50, activeCeoCount: 1 })).toEqual({ allowed: true, requiresApproval: false });
  });
  it('rechaza grados no canónicos y ascensos que no suben', () => {
    expect(checkStaffAction({ actor: ceo, target: { userId: 5, grade: 30, active: true }, action: 'promote', newGrade: 99, activeCeoCount: 1 })).toMatchObject({ code: 'INVALID_GRADE' });
    expect(checkStaffAction({ actor: ceo, target: { userId: 5, grade: 50, active: true }, action: 'promote', newGrade: 30, activeCeoCount: 1 })).toMatchObject({ code: 'INVALID_PROMOTION' });
  });
  it('protege la última cuenta CEO activa', () => {
    expect(checkStaffAction({ actor: ceo, target: { userId: 9, grade: 100, active: true }, action: 'dismiss', activeCeoCount: 1 })).toMatchObject({ allowed: false, code: 'LAST_CEO' });
  });
  it('CEO sobre otro CEO requiere aprobación', () => {
    expect(checkStaffAction({ actor: ceo, target: { userId: 9, grade: 100, active: true }, action: 'demote', newGrade: 90, activeCeoCount: 2 })).toEqual({ allowed: true, requiresApproval: true });
  });
  it('un CEO único puede nombrar un segundo CEO; con varios CEO requiere aprobación', () => {
    expect(checkStaffAction({ actor: ceo, target: { userId: 5, grade: 90, active: true }, action: 'promote', newGrade: 100, activeCeoCount: 1 })).toEqual({ allowed: true, requiresApproval: false });
    expect(checkStaffAction({ actor: ceo, target: { userId: 5, grade: 90, active: true }, action: 'promote', newGrade: 100, activeCeoCount: 2 })).toEqual({ allowed: true, requiresApproval: true });
  });
});
