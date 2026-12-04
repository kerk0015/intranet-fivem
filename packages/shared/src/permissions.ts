import { GRADES, type CanonicalGrade } from './grades';

/**
 * Catálogo de permisos granulares (módulo.acción). Se siembra en `intranet_permissions`
 * mediante migración y se comprueba SIEMPRE en el backend.
 */
export const PERMISSIONS = {
  // GENERAL
  'dashboard.view': 'Ver dashboard',
  'activity.view': 'Ver centro de actividad',
  'calendar.view': 'Ver calendario',
  'calendar.manage': 'Gestionar eventos del calendario',
  'announcements.view': 'Ver comunicados',
  'announcements.publish': 'Publicar comunicados',
  'announcements.publish_direction': 'Publicar comunicados de Dirección',
  // COMUNIDAD
  'players.view': 'Ver directorio de jugadores',
  'players.view_inventory': 'Ver inventarios de jugadores',
  'players.view_economy': 'Ver economía de jugadores',
  'players.view_history': 'Ver historial administrativo de jugadores',
  'players.view_identifiers': 'Ver identificadores vinculados',
  'players.online': 'Ver jugadores conectados',
  'connections.view': 'Ver conexiones de FiveM',
  'connections.view_sensitive': 'Ver datos de conexión sensibles (seguridad)',
  'identities.view': 'Ver identidades vinculadas',
  'identities.manage': 'Gestionar vinculación de identidades',
  // ORGANIZACIONES
  'factions.view': 'Ver facciones y empresas',
  'factions.manage': 'Configurar clasificación de facciones',
  'mafias.view': 'Ver mafias',
  'mafias.view_inventory': 'Ver inventarios de mafias',
  'mafias.manage': 'Gestionar configuración de mafias',
  // BIENES Y ECONOMÍA
  'economy.view': 'Ver economía general',
  'inventories.view': 'Ver inventarios',
  'weapons.view': 'Ver armas virtuales',
  'vehicles.view': 'Ver vehículos',
  'properties.view': 'Ver propiedades',
  'societies.view': 'Ver cuentas de sociedades',
  'vip.view': 'Ver VIP y beneficios',
  // ADMINISTRACIÓN
  'staff.view': 'Ver gestión de Staff',
  'staff.manage': 'Gestionar Staff (incorporar, ascender, descender...)',
  'staff.dismiss': 'Destituir y suspender Staff',
  'staff.evaluate': 'Evaluar Staff',
  'staff.notes': 'Ver y escribir observaciones internas',
  'staff.leaves': 'Gestionar licencias y ausencias',
  'ranks.view': 'Ver rangos y permisos',
  'ranks.manage': 'Modificar rangos y permisos',
  'departments.view': 'Ver departamentos internos',
  'departments.manage': 'Gestionar departamentos internos',
  'sanctions.view': 'Ver sanciones',
  'sanctions.create': 'Aplicar sanciones',
  'sanctions.revoke': 'Revocar sanciones',
  'sanctions.appeals': 'Resolver apelaciones',
  'tickets.view': 'Ver tickets',
  'tickets.manage': 'Gestionar tickets',
  'applications.view': 'Ver postulaciones',
  'applications.review': 'Resolver postulaciones',
  'logs.view': 'Ver bitácoras',
  'logs.manage': 'Gestionar bitácoras de otros miembros',
  'performance.view': 'Ver rendimiento del Staff',
  // GESTIÓN INTERNA
  'tasks.view': 'Ver tareas',
  'tasks.manage': 'Crear y asignar tareas',
  'documents.view': 'Ver documentación',
  'documents.manage': 'Editar documentación',
  'cases.view': 'Ver expedientes',
  'cases.manage': 'Gestionar expedientes',
  'suggestions.view': 'Ver sugerencias',
  'suggestions.review': 'Resolver sugerencias',
  // DIRECCIÓN
  'ceo.panel': 'Acceso al Panel CEO',
  'orgchart.view': 'Ver organigrama',
  'reports.executive': 'Ver informes ejecutivos',
  'audit.view': 'Ver auditoría',
  'security.view': 'Ver panel de seguridad',
  'security.manage': 'Gestionar políticas de seguridad',
  'settings.manage': 'Gestionar configuración general',
  'integrations.manage': 'Gestionar integraciones',
  'system.view': 'Ver estado del sistema',
  'users.manage': 'Gestionar cuentas internas',
  'approvals.resolve': 'Aprobar modificaciones importantes',
  // ACCIONES EN FIVEM (además requieren `admin_permissions` del grado)
  'fivem.actions': 'Ejecutar acciones autorizadas en FiveM',
  // REPORTES, PERSONAJES, CÓDIGOS VIP, MAFIAS Y ESTADÍSTICAS (operaciones que se ejecutan en FiveM vía bridge)
  'reports.view': 'Ver reportes en tiempo real',
  'reports.manage': 'Atender, responder, transferir y cerrar reportes',
  'stats.view': 'Ver estadísticas de actividad y tiempo de juego',
  'characters.give_coins': 'Entregar coins a personajes',
  'characters.clear_inventory': 'Limpiar inventarios de personajes',
  'characters.give_vehicle': 'Entregar vehículos a personajes',
  'characters.jail': 'Enviar a prisión y liberar personajes',
  'vip_codes.view': 'Ver códigos VIP y canjes',
  'vip_codes.manage': 'Generar, desactivar y revocar códigos VIP',
  'mafias.create': 'Crear mafias y modificar su configuración',
  'mafias.members': 'Gestionar integrantes y rangos de mafias',
  'mafias.assets': 'Gestionar vehículos y depósitos de mafias',
  'staff.ic_ranks': 'Asignar y retirar rangos administrativos IC (users.admin)',
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as PermissionKey[];

/** Permisos considerados sensibles: su uso de lectura se audita. */
export const SENSITIVE_PERMISSIONS: readonly PermissionKey[] = [
  'connections.view_sensitive',
  'players.view_identifiers',
  'staff.notes',
  'audit.view',
  'security.view',
];

const MOD: PermissionKey[] = [
  'dashboard.view', 'activity.view', 'calendar.view', 'announcements.view',
  'players.view', 'players.online', 'players.view_history', 'connections.view', 'identities.view',
  'factions.view', 'mafias.view', 'vehicles.view', 'properties.view',
  'staff.view', 'departments.view', 'sanctions.view', 'sanctions.create',
  'tickets.view', 'tickets.manage', 'logs.view', 'tasks.view', 'documents.view',
  'cases.view', 'suggestions.view', 'orgchart.view', 'fivem.actions',
  'reports.view', 'reports.manage', 'stats.view',
];
const ADMIN: PermissionKey[] = [
  ...MOD,
  'players.view_inventory', 'players.view_economy', 'players.view_identifiers',
  'mafias.view_inventory', 'economy.view', 'inventories.view', 'weapons.view', 'societies.view', 'vip.view',
  'sanctions.revoke', 'applications.view', 'performance.view', 'tasks.manage', 'calendar.manage',
  'cases.manage', 'announcements.publish', 'ranks.view', 'characters.jail',
];
const HEAD: PermissionKey[] = [
  ...ADMIN,
  'staff.manage', 'staff.evaluate', 'staff.notes', 'staff.leaves', 'logs.manage', 'sanctions.appeals',
  'applications.review', 'suggestions.review', 'documents.manage', 'factions.manage', 'mafias.manage',
  'identities.manage', 'audit.view', 'departments.manage',
  'characters.clear_inventory', 'vip_codes.view', 'mafias.members', 'staff.ic_ranks',
];
const COO: PermissionKey[] = [
  ...HEAD,
  'staff.dismiss', 'reports.executive', 'security.view', 'connections.view_sensitive', 'system.view',
  'announcements.publish_direction', 'users.manage', 'integrations.manage',
  'characters.give_coins', 'characters.give_vehicle', 'vip_codes.manage', 'mafias.create', 'mafias.assets',
];

/** Permisos por defecto de cada rol de sistema (editables desde "Rangos y permisos"). */
export const DEFAULT_ROLE_PERMISSIONS: Record<CanonicalGrade, readonly PermissionKey[]> = {
  [GRADES.NONE]: [],
  [GRADES.MODERATOR]: MOD,
  [GRADES.ADMIN]: [...new Set(ADMIN)],
  [GRADES.HEAD_STAFF]: [...new Set(HEAD)],
  [GRADES.COO]: [...new Set(COO)],
  [GRADES.CEO]: ALL_PERMISSIONS,
};

/** Permisos que SOLO el CEO puede tener, independientemente de overrides. */
export const CEO_ONLY_PERMISSIONS: readonly PermissionKey[] = [
  'ceo.panel', 'ranks.manage', 'settings.manage', 'security.manage', 'approvals.resolve',
];

export function isPermissionKey(v: string): v is PermissionKey {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, v);
}

/**
 * Calcula el conjunto efectivo de permisos.
 * Orden: rol de sistema por grado -> roles adicionales -> overrides (deny gana a allow).
 * Los permisos exclusivos de CEO se eliminan si el grado no es CEO.
 */
export function resolvePermissions(input: {
  grade: CanonicalGrade;
  rolePermissions: readonly string[];
  overrides?: readonly { permission: string; effect: 'allow' | 'deny' }[];
}): Set<PermissionKey> {
  const set = new Set<PermissionKey>();
  if (input.grade === 0) return set; // grado 0: sin acceso, sin excepciones
  for (const p of input.rolePermissions) if (isPermissionKey(p)) set.add(p);
  for (const o of input.overrides ?? []) {
    if (!isPermissionKey(o.permission)) continue;
    if (o.effect === 'allow') set.add(o.permission);
  }
  for (const o of input.overrides ?? []) {
    if (o.effect === 'deny' && isPermissionKey(o.permission)) set.delete(o.permission);
  }
  if (input.grade !== GRADES.CEO) for (const p of CEO_ONLY_PERMISSIONS) set.delete(p);
  return set;
}
