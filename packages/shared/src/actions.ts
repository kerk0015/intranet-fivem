import { z } from 'zod';
import type { PermissionKey } from './permissions';

/**
 * Acciones que la intranet puede solicitar al recurso `intranet_bridge`.
 * Lista cerrada: NO existe ninguna acción de consola arbitraria ni SQL libre.
 *  - `permission`: permiso de la intranet exigido (además de `fivem.actions`).
 *  - `adminPermission`: clave de `admin_permissions.permission` exigida al grado del Staff (si existe la fila).
 *  - `dedicated`: solo puede encolarse desde su endpoint específico (que valida reglas de negocio y registra la operación),
 *    nunca desde el endpoint genérico de acciones.
 */
interface ActionDef { label: string; adminPermission: string | null; minGrade: number; permission: PermissionKey; dedicated?: boolean }

export const BRIDGE_ACTIONS = {
  kick: { label: 'Expulsar del servidor', adminPermission: 'kick', minGrade: 30, permission: 'fivem.actions' },
  warn: { label: 'Advertir', adminPermission: 'warn', minGrade: 30, permission: 'fivem.actions' },
  message: { label: 'Enviar mensaje privado', adminPermission: null, minGrade: 30, permission: 'fivem.actions' },
  setjob: { label: 'Cambiar trabajo', adminPermission: 'setjob', minGrade: 50, permission: 'fivem.actions' },
  revive: { label: 'Revivir', adminPermission: null, minGrade: 50, permission: 'fivem.actions' },
  freeze: { label: 'Congelar', adminPermission: 'freeze', minGrade: 80, permission: 'fivem.actions' },
  unfreeze: { label: 'Descongelar', adminPermission: 'unfreeze', minGrade: 80, permission: 'fivem.actions' },
  refresh_player: { label: 'Actualizar datos en vivo', adminPermission: null, minGrade: 30, permission: 'fivem.actions' },
  ban: { label: 'Banear (bm_bans)', adminPermission: 'ban', minGrade: 50, permission: 'sanctions.create' },
  unban: { label: 'Revocar baneo (bm_bans)', adminPermission: 'unban', minGrade: 50, permission: 'sanctions.revoke' },
  // Personajes
  give_coins: { label: 'Entregar coins', adminPermission: null, minGrade: 90, permission: 'characters.give_coins', dedicated: true },
  clear_inventory: { label: 'Limpiar inventario', adminPermission: null, minGrade: 80, permission: 'characters.clear_inventory', dedicated: true },
  give_vehicle: { label: 'Entregar vehículo', adminPermission: null, minGrade: 90, permission: 'characters.give_vehicle', dedicated: true },
  jail: { label: 'Enviar a prisión', adminPermission: null, minGrade: 50, permission: 'characters.jail', dedicated: true },
  unjail: { label: 'Liberar de prisión', adminPermission: null, minGrade: 50, permission: 'characters.jail', dedicated: true },
  set_staff_rank: { label: 'Cambiar rango administrativo IC', adminPermission: null, minGrade: 80, permission: 'staff.ic_ranks', dedicated: true },
  // Reportes
  report_reply: { label: 'Responder reporte en el juego', adminPermission: null, minGrade: 30, permission: 'reports.manage', dedicated: true },
  report_close: { label: 'Cerrar reporte en el juego', adminPermission: null, minGrade: 30, permission: 'reports.manage', dedicated: true },
  // Mafias (mrv_mafias)
  mafia_create: { label: 'Crear mafia', adminPermission: null, minGrade: 90, permission: 'mafias.create', dedicated: true },
  mafia_update: { label: 'Modificar mafia', adminPermission: null, minGrade: 90, permission: 'mafias.create', dedicated: true },
  mafia_member_set: { label: 'Agregar o cambiar rango de integrante', adminPermission: null, minGrade: 80, permission: 'mafias.members', dedicated: true },
  mafia_member_remove: { label: 'Retirar integrante de mafia', adminPermission: null, minGrade: 80, permission: 'mafias.members', dedicated: true },
  mafia_vehicle_add: { label: 'Agregar vehículo a mafia', adminPermission: null, minGrade: 90, permission: 'mafias.assets', dedicated: true },
  mafia_vehicle_remove: { label: 'Retirar vehículo de mafia', adminPermission: null, minGrade: 90, permission: 'mafias.assets', dedicated: true },
  mafia_stash_item: { label: 'Modificar depósito de mafia', adminPermission: null, minGrade: 90, permission: 'mafias.assets', dedicated: true },
} as const satisfies Record<string, ActionDef>;

export type BridgeActionType = keyof typeof BRIDGE_ACTIONS;
export const GENERIC_ACTIONS = (Object.keys(BRIDGE_ACTIONS) as BridgeActionType[]).filter((k) => !(BRIDGE_ACTIONS[k] as ActionDef).dedicated);
export const ACTION_STATUSES = ['pending', 'executing', 'completed', 'failed', 'expired'] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number];

const serverId = z.number().int().positive().max(65535);
const reason = z.string().trim().min(3).max(500);
/** users.identifier (license sin prefijo, 40 hex). */
export const characterIdentifierSchema = z.string().regex(/^[0-9a-f]{40}$/);
const identifier = characterIdentifierSchema;

/** Matrícula de GTA: 1–8 caracteres, mayúsculas, dígitos y espacios internos. */
export const plateSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9](?:[A-Z0-9 ]{0,6}[A-Z0-9])?$/, 'Matrícula inválida (1–8 caracteres: letras, números y espacios internos).');
/** Nombre de modelo de spawn (minúsculas, dígitos y guion bajo). */
export const vehicleModelSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{2,32}$/, 'Modelo inválido.');

const rgb = z.object({ r: z.number().int().min(0).max(255), g: z.number().int().min(0).max(255), b: z.number().int().min(0).max(255) });
export const vec3Schema = z.object({ x: z.number().finite().min(-10000).max(10000), y: z.number().finite().min(-10000).max(10000), z: z.number().finite().min(-500).max(3000) });
export const vec4Schema = vec3Schema.extend({ w: z.number().finite().min(-360).max(360) });

/** Nombre de mafia en mrv_mafias (clave del registro, de stashes de ox_inventory y de miembros). */
export const mafiaNameSchema = z.string().trim().regex(/^[A-Za-z0-9 _-]{2,40}$/, 'Nombre inválido: 2–40 caracteres (letras, números, espacio, guion o guion bajo).');

/** Propiedades opcionales del vehículo (formato ESX vehicleProps; solo un subconjunto seguro). */
export const vehiclePropsSchema = z.object({
  color1: z.number().int().min(0).max(160).optional(),
  color2: z.number().int().min(0).max(160).optional(),
  customPrimaryColor: rgb.optional(),
  customSecondaryColor: rgb.optional(),
  plateIndex: z.number().int().min(0).max(5).optional(),
  windowTint: z.number().int().min(-1).max(6).optional(),
  modEngine: z.number().int().min(-1).max(4).optional(),
  modBrakes: z.number().int().min(-1).max(3).optional(),
  modTransmission: z.number().int().min(-1).max(3).optional(),
  modSuspension: z.number().int().min(-1).max(4).optional(),
  modArmor: z.number().int().min(-1).max(5).optional(),
  modTurbo: z.boolean().optional(),
  modXenon: z.boolean().optional(),
}).strict();

export const mafiaPointsSchema = z.object({
  garage: vec4Schema.optional(),
  heli: vec4Schema.optional(),
  inventory: vec3Schema.optional(),
  revivir: vec3Schema.optional(),
  wardobe: vec3Schema.optional(),
  accesories: vec3Schema.optional(),
  shop: vec3Schema.optional(),
}).strict();

export const bridgeActionPayloadSchemas = {
  kick: z.object({ serverId, reason }),
  warn: z.object({ serverId, reason }),
  message: z.object({ serverId, message: z.string().trim().min(1).max(300) }),
  setjob: z.object({ serverId, job: z.string().regex(/^[a-z0-9_]{1,64}$/), grade: z.number().int().min(0).max(100), slot: z.enum(['job', 'job2']).default('job') }),
  revive: z.object({ serverId }),
  freeze: z.object({ serverId }),
  unfreeze: z.object({ serverId }),
  refresh_player: z.object({ serverId }),
  ban: z.object({ identifier, serverId: serverId.optional(), reason, durationHours: z.number().int().min(0).max(87600), staffName: z.string().max(100).optional() }),
  unban: z.object({ source: z.enum(['bm_bans', 'fivem_bans', 'bans']), banId: z.string().min(1).max(40), reason, staffName: z.string().max(100).optional() }),
  give_coins: z.object({ identifier, amount: z.number().int().min(1).max(10_000_000), account: z.string().regex(/^[a-z_]{2,20}$/), reason, staffName: z.string().max(100) }),
  clear_inventory: z.object({ identifier, includeStashes: z.boolean(), reason, staffName: z.string().max(100) }),
  give_vehicle: z.object({ identifier, model: vehicleModelSchema, plate: plateSchema, type: z.enum(['car', 'boat', 'heli', 'plane']), props: vehiclePropsSchema, staffName: z.string().max(100) }),
  jail: z.object({ identifier, minutes: z.number().int().min(1).max(10_080), reason, recordId: z.number().int().positive(), staffName: z.string().max(100) }),
  unjail: z.object({ identifier, reason, recordId: z.number().int().positive(), staffName: z.string().max(100) }),
  set_staff_rank: z.object({ identifier, level: z.number().int().min(0).max(99), staffName: z.string().max(100) }),
  report_reply: z.object({ externalKey: z.string().regex(/^[0-9]{1,20}:[0-9]{1,10}$/).nullable(), identifier: identifier.nullable(), serverId: serverId.nullable(), message: z.string().trim().min(1).max(500), staffName: z.string().max(100) }),
  report_close: z.object({ externalKey: z.string().regex(/^[0-9]{1,20}:[0-9]{1,10}$/).nullable(), identifier: identifier.nullable(), serverId: serverId.nullable(), staffName: z.string().max(100), reason: z.string().max(500) }),
  mafia_create: z.object({
    name: mafiaNameSchema, level: z.number().int().min(1).max(4), expirationDays: z.number().int().min(1).max(3650),
    leader: z.object({ identifier, name: z.string().trim().min(1).max(60) }).nullable(),
    points: mafiaPointsSchema.extend({ garage: vec4Schema, inventory: vec3Schema }),
    vehicleColor: z.object({ primaryColor: rgb, secondaryColor: rgb }),
    vehicles: z.array(vehicleModelSchema).max(50),
  }),
  mafia_update: z.object({
    name: mafiaNameSchema, level: z.number().int().min(1).max(4).optional(), expirationDays: z.number().int().min(1).max(3650).optional(),
    points: mafiaPointsSchema.optional(), vehicleColor: z.object({ primaryColor: rgb, secondaryColor: rgb }).optional(),
  }),
  mafia_member_set: z.object({ name: mafiaNameSchema, identifier, rank: z.union([z.literal(0), z.literal(1)]), memberName: z.string().trim().min(1).max(60) }),
  mafia_member_remove: z.object({ name: mafiaNameSchema, identifier }),
  mafia_vehicle_add: z.object({ name: mafiaNameSchema, model: vehicleModelSchema }),
  mafia_vehicle_remove: z.object({ name: mafiaNameSchema, model: vehicleModelSchema }),
  mafia_stash_item: z.object({ name: mafiaNameSchema, stash: z.enum(['main', 'boss']), item: z.string().regex(/^[A-Za-z0-9_]{1,64}$/), count: z.number().int().min(-100_000).max(100_000).refine((n) => n !== 0) }),
} satisfies Record<BridgeActionType, z.ZodTypeAny>;

export type BridgeActionPayload<T extends BridgeActionType> = z.infer<(typeof bridgeActionPayloadSchemas)[T]>;

/** Niveles administrativos IC definidos en bm_lib/config.lua (users.admin). */
export const IC_STAFF_LEVELS: Record<number, string> = {
  0: 'Usuario', 1: 'Low Staff', 2: 'Mid Staff', 3: 'High Staff', 4: 'Head Staff', 5: 'Sub DG', 6: 'Director General', 98: 'COO', 99: 'CEO',
};
export const isIcStaffLevel = (n: number): boolean => Object.prototype.hasOwnProperty.call(IC_STAFF_LEVELS, n);

/** Niveles de mafia de mrv_mafias (mafias:updateMafiaLevel). */
export const MAFIA_LEVELS: Record<number, string> = { 1: 'Bajo', 2: 'Medio', 3: 'Alto', 4: 'Super' };
