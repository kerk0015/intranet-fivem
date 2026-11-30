import { GRADES, canonicalGrade, type CanonicalGrade } from './grades.js';

export interface Actor {
  userId: number;
  grade: CanonicalGrade;
}
export interface Target {
  userId: number;
  grade: CanonicalGrade;
  active: boolean;
}

export type StaffAction =
  | 'promote'
  | 'demote'
  | 'dismiss'
  | 'suspend'
  | 'warn'
  | 'set_permissions'
  | 'assign_department'
  | 'assign_supervisor'
  | 'reset_access'
  | 'evaluate'
  | 'note';

export type HierarchyDecision =
  | { allowed: true; requiresApproval: boolean }
  | { allowed: false; code: string; message: string };

const deny = (code: string, message: string): HierarchyDecision => ({ allowed: false, code, message });

/**
 * Reglas anti-escalamiento de privilegios. Se aplican en el backend antes de cualquier
 * modificación de Staff. Funciones puras: cubiertas por tests unitarios.
 *
 * 1. Nadie puede modificar su propio rango, permisos o estado.
 * 2. Solo se puede actuar sobre usuarios de jerarquía estrictamente inferior.
 *    Excepción: CEO sobre otro CEO, que exige aprobación de un tercer CEO.
 * 3. No se puede asignar un grado igual o superior al propio (salvo CEO -> CEO, con aprobación).
 * 4. La última cuenta CEO activa no puede ser degradada, destituida, suspendida ni revocada.
 */
export function checkStaffAction(params: {
  actor: Actor;
  target: Target;
  action: StaffAction;
  newGrade?: number;
  activeCeoCount: number;
}): HierarchyDecision {
  const { actor, target, action, activeCeoCount } = params;
  const selfActions: StaffAction[] = ['note'];
  if (actor.userId === target.userId && !selfActions.includes(action)) {
    return deny('SELF_MODIFICATION', 'No puedes realizar esta acción sobre tu propia cuenta.');
  }
  if (actor.grade === GRADES.NONE) return deny('NO_ACCESS', 'Tu cuenta no tiene grado administrativo.');

  const destructive: StaffAction[] = ['demote', 'dismiss', 'suspend', 'reset_access', 'set_permissions'];
  if (target.grade === GRADES.CEO && target.active && destructive.includes(action)) {
    const newGrade = params.newGrade !== undefined ? canonicalGrade(params.newGrade) : undefined;
    const losesCeo = action !== 'set_permissions' && action !== 'reset_access' ? true : false;
    if (losesCeo && (newGrade === undefined || newGrade < GRADES.CEO) && activeCeoCount <= 1) {
      return deny('LAST_CEO', 'No se puede retirar la última cuenta CEO activa.');
    }
  }

  let requiresApproval = false;
  if (target.grade >= actor.grade) {
    if (actor.grade === GRADES.CEO && target.grade === GRADES.CEO) {
      requiresApproval = true;
    } else {
      return deny('HIERARCHY', 'No puedes modificar a un usuario de jerarquía igual o superior.');
    }
  }

  if (params.newGrade !== undefined) {
    const ng = canonicalGrade(params.newGrade);
    if (params.newGrade !== ng) return deny('INVALID_GRADE', 'El grado indicado no es un grado válido.');
    if (action === 'promote' && ng <= target.grade) return deny('INVALID_PROMOTION', 'El nuevo grado debe ser superior.');
    if (action === 'demote' && ng >= target.grade) return deny('INVALID_DEMOTION', 'El nuevo grado debe ser inferior.');
    if (ng >= actor.grade) {
      if (actor.grade === GRADES.CEO && ng === GRADES.CEO) requiresApproval = activeCeoCount > 1 || requiresApproval;
      else return deny('GRADE_ABOVE_ACTOR', 'No puedes asignar un grado igual o superior al tuyo.');
    }
  }
  return { allowed: true, requiresApproval };
}
