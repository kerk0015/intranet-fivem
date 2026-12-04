import {
  Activity, BadgeCheck, Ban, Bell, BookOpen, Boxes, Briefcase, Building2, Cable, CalendarDays, Car, Clock, Crosshair, Crown, FileChartColumn,
  FileUser, Fingerprint, Flag, FolderLock, Gavel, Gem, GitFork, House, KeyRound, Landmark, LayoutDashboard, Lightbulb, ListChecks, Megaphone,
  Network, Package, PartyPopper, PlugZap, Presentation, Radio, Scale, ScrollText, Server, Settings, Shield, ShieldAlert, Skull, SquareKanban,
  SquareUser, Swords, Ticket, TrendingUp, TriangleAlert, Users, Wallet, Circle, ShieldCheck, ClipboardList, Timer, TicketCheck, type LucideIcon,
} from 'lucide-react';

/** Mapa estático de iconos usados por la navegación (evita importar toda la librería). */
const ICONS: Record<string, LucideIcon> = {
  Activity, BadgeCheck, Ban, Bell, BookOpen, Boxes, Briefcase, Building2, Cable, CalendarDays, Car, Clock, Crosshair, Crown,
  FileBarChart: FileChartColumn, FileUser, Fingerprint, Flag, FolderLock, Gavel, Gem, GitFork, Home: House, KeyRound, Landmark, LayoutDashboard,
  Lightbulb, ListChecks, Megaphone, Network, Package, PartyPopper, PlugZap, Presentation, Radio, Scale, ScrollText, Server, Settings, Shield,
  ShieldAlert, Skull, KanbanSquare: SquareKanban, UserSquare: SquareUser, Swords, Ticket, TrendingUp, TriangleAlert, Users, Wallet,
  ShieldCheck, ClipboardList, Timer, TicketCheck,
};

export function NavIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? Circle;
  return <Icon className={className} aria-hidden />;
}
