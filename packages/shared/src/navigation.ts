import type { PermissionKey } from './permissions';

export interface NavItem {
  key: string;
  label: string;
  href: string;
  icon: string; // nombre de icono Lucide
  permission: PermissionKey;
}
export interface NavSection {
  key: string;
  label: string;
  items: NavItem[];
}

/** Estructura del menú lateral (punto 6). El backend filtra con los permisos efectivos. */
export const NAVIGATION: NavSection[] = [
  {
    key: 'general', label: 'General', items: [
      { key: 'dashboard', label: 'Dashboard', href: '/dashboard', icon: 'LayoutDashboard', permission: 'dashboard.view' },
      { key: 'activity', label: 'Centro de actividad', href: '/actividad', icon: 'Activity', permission: 'activity.view' },
      { key: 'notifications', label: 'Notificaciones', href: '/notificaciones', icon: 'Bell', permission: 'dashboard.view' },
      { key: 'calendar', label: 'Calendario', href: '/calendario', icon: 'CalendarDays', permission: 'calendar.view' },
      { key: 'announcements', label: 'Comunicados internos', href: '/comunicados', icon: 'Megaphone', permission: 'announcements.view' },
    ],
  },
  {
    key: 'community', label: 'Gestión de comunidad', items: [
      { key: 'players', label: 'Jugadores', href: '/jugadores', icon: 'Users', permission: 'players.view' },
      { key: 'online', label: 'Jugadores conectados', href: '/jugadores/conectados', icon: 'Radio', permission: 'players.online' },
      { key: 'characters', label: 'Personajes', href: '/personajes', icon: 'UserSquare', permission: 'players.view' },
      { key: 'connections', label: 'Conexiones y sesiones', href: '/conexiones', icon: 'PlugZap', permission: 'connections.view' },
      { key: 'identities', label: 'Identidades vinculadas', href: '/identidades', icon: 'Fingerprint', permission: 'identities.view' },
    ],
  },
  {
    key: 'organizations', label: 'Organizaciones', items: [
      { key: 'factions', label: 'Facciones', href: '/facciones', icon: 'Shield', permission: 'factions.view' },
      { key: 'faction-bosses', label: 'Jefes de facciones', href: '/facciones/jefes', icon: 'Crown', permission: 'factions.view' },
      { key: 'mafias', label: 'Mafias', href: '/mafias', icon: 'Skull', permission: 'mafias.view' },
      { key: 'mafia-bosses', label: 'Jefes de mafias', href: '/mafias/jefes', icon: 'Swords', permission: 'mafias.view' },
      { key: 'businesses', label: 'Empresas', href: '/empresas', icon: 'Building2', permission: 'factions.view' },
      { key: 'org-departments', label: 'Departamentos', href: '/facciones/departamentos', icon: 'Network', permission: 'factions.view' },
    ],
  },
  {
    key: 'economy', label: 'Bienes y economía', items: [
      { key: 'economy', label: 'Economía general', href: '/economia', icon: 'Wallet', permission: 'economy.view' },
      { key: 'inventories', label: 'Inventarios', href: '/inventarios', icon: 'Package', permission: 'inventories.view' },
      { key: 'weapons', label: 'Armas virtuales', href: '/armas', icon: 'Crosshair', permission: 'weapons.view' },
      { key: 'vehicles', label: 'Vehículos', href: '/vehiculos', icon: 'Car', permission: 'vehicles.view' },
      { key: 'properties', label: 'Propiedades', href: '/propiedades', icon: 'Home', permission: 'properties.view' },
      { key: 'societies', label: 'Cuentas de sociedades', href: '/sociedades', icon: 'Landmark', permission: 'societies.view' },
      { key: 'vip', label: 'VIP y beneficios', href: '/vip', icon: 'Gem', permission: 'vip.view' },
      { key: 'vip-codes', label: 'Códigos VIP', href: '/vip/codigos', icon: 'TicketCheck', permission: 'vip_codes.view' },
    ],
  },
  {
    key: 'administration', label: 'Administración', items: [
      { key: 'staff', label: 'Gestión de Staff', href: '/staff', icon: 'BadgeCheck', permission: 'staff.view' },
      { key: 'ranks', label: 'Rangos y permisos', href: '/rangos', icon: 'KeyRound', permission: 'ranks.view' },
      { key: 'departments', label: 'Departamentos internos', href: '/departamentos', icon: 'Boxes', permission: 'departments.view' },
      { key: 'sanctions', label: 'Sanciones', href: '/sanciones', icon: 'Gavel', permission: 'sanctions.view' },
      { key: 'bans', label: 'Baneos', href: '/sanciones/baneos', icon: 'Ban', permission: 'sanctions.view' },
      { key: 'warnings', label: 'Advertencias', href: '/sanciones/advertencias', icon: 'TriangleAlert', permission: 'sanctions.view' },
      { key: 'reports', label: 'Reportes en vivo', href: '/reportes', icon: 'Flag', permission: 'reports.view' },
      { key: 'ic-ranks', label: 'Rangos IC del Staff', href: '/staff/rangos-ic', icon: 'ShieldCheck', permission: 'staff.view' },
      { key: 'operations', label: 'Operaciones sobre personajes', href: '/operaciones', icon: 'ClipboardList', permission: 'players.view_history' },
      { key: 'stats', label: 'Tiempo de juego', href: '/estadisticas', icon: 'Timer', permission: 'stats.view' },
      { key: 'tickets', label: 'Tickets', href: '/tickets', icon: 'Ticket', permission: 'tickets.view' },
      { key: 'applications', label: 'Postulaciones', href: '/postulaciones', icon: 'FileUser', permission: 'applications.view' },
      { key: 'logs', label: 'Bitácoras', href: '/bitacoras', icon: 'Clock', permission: 'logs.view' },
      { key: 'performance', label: 'Rendimiento del Staff', href: '/rendimiento', icon: 'TrendingUp', permission: 'performance.view' },
    ],
  },
  {
    key: 'internal', label: 'Gestión interna', items: [
      { key: 'tasks', label: 'Tareas', href: '/tareas', icon: 'KanbanSquare', permission: 'tasks.view' },
      { key: 'meetings', label: 'Reuniones', href: '/reuniones', icon: 'Presentation', permission: 'calendar.view' },
      { key: 'docs', label: 'Documentación', href: '/documentos', icon: 'BookOpen', permission: 'documents.view' },
      { key: 'procedures', label: 'Procedimientos internos', href: '/documentos?categoria=procedure', icon: 'ListChecks', permission: 'documents.view' },
      { key: 'regulations', label: 'Normativas', href: '/documentos?categoria=regulation', icon: 'Scale', permission: 'documents.view' },
      { key: 'cases', label: 'Expedientes', href: '/expedientes', icon: 'FolderLock', permission: 'cases.view' },
      { key: 'suggestions', label: 'Sugerencias', href: '/sugerencias', icon: 'Lightbulb', permission: 'suggestions.view' },
      { key: 'events', label: 'Eventos', href: '/eventos', icon: 'PartyPopper', permission: 'calendar.view' },
    ],
  },
  {
    key: 'direction', label: 'Dirección', items: [
      { key: 'ceo', label: 'Panel CEO', href: '/direccion', icon: 'Briefcase', permission: 'ceo.panel' },
      { key: 'orgchart', label: 'Organigrama', href: '/organigrama', icon: 'GitFork', permission: 'orgchart.view' },
      { key: 'exec-reports', label: 'Informes ejecutivos', href: '/informes', icon: 'FileBarChart', permission: 'reports.executive' },
      { key: 'audit', label: 'Auditoría', href: '/auditoria', icon: 'ScrollText', permission: 'audit.view' },
      { key: 'security', label: 'Seguridad', href: '/seguridad', icon: 'ShieldAlert', permission: 'security.view' },
      { key: 'settings', label: 'Configuración general', href: '/configuracion', icon: 'Settings', permission: 'settings.manage' },
      { key: 'integrations', label: 'Integraciones', href: '/integraciones', icon: 'Cable', permission: 'integrations.manage' },
      { key: 'system', label: 'Estado del sistema', href: '/sistema', icon: 'Server', permission: 'system.view' },
    ],
  },
];

export function filterNavigation(perms: ReadonlySet<string>): NavSection[] {
  return NAVIGATION.map((s) => ({ ...s, items: s.items.filter((i) => perms.has(i.permission)) })).filter((s) => s.items.length > 0);
}
