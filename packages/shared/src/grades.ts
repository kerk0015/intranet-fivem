/**
 * Jerarquía administrativa basada en `bm_admin_users.grade`
 * (comentario de la columna: 0=Sin acceso, 30=Mod, 50=Admin, 80=Head, 90=COO, 100=CEO).
 */
export const GRADES = {
  NONE: 0,
  MODERATOR: 30,
  ADMIN: 50,
  HEAD_STAFF: 80,
  COO: 90,
  CEO: 100,
} as const;

export type CanonicalGrade = (typeof GRADES)[keyof typeof GRADES];

export const CANONICAL_GRADES: readonly CanonicalGrade[] = [0, 30, 50, 80, 90, 100];

export const GRADE_LABELS: Record<CanonicalGrade, string> = {
  0: 'Sin acceso',
  30: 'Moderador',
  50: 'Administrador',
  80: 'Head Staff',
  90: 'COO',
  100: 'CEO',
};

export const GRADE_ROLE_KEYS: Record<CanonicalGrade, string> = {
  0: 'none',
  30: 'moderator',
  50: 'administrator',
  80: 'head_staff',
  90: 'coo',
  100: 'ceo',
};

/**
 * Convierte un grado arbitrario (p.ej. 99, presente en el dump) al grado canónico inmediatamente
 * inferior. Un grado no canónico NUNCA otorga más privilegios que el canónico inferior.
 */
export function canonicalGrade(raw: unknown): CanonicalGrade {
  const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? '0'), 10);
  if (!Number.isFinite(n) || n <= 0) return 0;
  let result: CanonicalGrade = 0;
  for (const g of CANONICAL_GRADES) if (n >= g) result = g;
  return result;
}

export function isCanonicalGrade(raw: number): raw is CanonicalGrade {
  return (CANONICAL_GRADES as readonly number[]).includes(raw);
}

export function gradeLabel(raw: unknown): string {
  return GRADE_LABELS[canonicalGrade(raw)];
}
