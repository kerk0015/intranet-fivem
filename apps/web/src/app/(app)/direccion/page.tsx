'use client';
import { Cable, KeyRound, ScrollText, Settings, ShieldAlert, Users } from 'lucide-react';
import Link from 'next/link';
import { ConfirmReason } from '@/components/confirm';
import { EmptyState, PageHeader, QueryState, Section } from '@/components/common';
import { ExecutiveReport } from '@/components/executive';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { fmtDate, GRADE_LABEL } from '@/lib/format';
import { useAction, useApi, useMe } from '@/lib/hooks';

interface Approval { id: number; action: string; target: string | null; payload: unknown; reason: string; status: string; created_at: string; expires_at: string; requested_by: string; requested_by_id: number; resolved_by: string | null; resolution_note: string | null }
const ACTION: Record<string, string> = { 'staff.promote': 'Ascenso', 'staff.demote': 'Descenso', 'staff.dismiss': 'Destitución', 'staff.suspend': 'Suspensión' };

export default function CeoPanelPage() {
  const me = useMe();
  const q = useApi<Approval[]>(['approvals'], '/approvals');
  const resolve = useAction<{ id: number; approve: boolean; note: string }>({ path: (b) => `/approvals/${b.id}/resolve`, invalidate: [['approvals'], ['staff']], success: 'Solicitud resuelta' });
  const links = [
    { href: '/staff', label: 'Usuarios internos', icon: <Users /> }, { href: '/rangos', label: 'Rangos y permisos', icon: <KeyRound /> }, { href: '/auditoria', label: 'Auditoría', icon: <ScrollText /> },
    { href: '/seguridad', label: 'Seguridad y retención', icon: <ShieldAlert /> }, { href: '/configuracion', label: 'Configuración', icon: <Settings /> }, { href: '/integraciones', label: 'Integraciones', icon: <Cable /> },
  ];
  return (
    <>
      <PageHeader title="Panel CEO" description="Dashboard ejecutivo y aprobación de modificaciones importantes. El rango CEO no desactiva protecciones ni permite consultar contraseñas, tokens o secretos." />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {links.map((l) => <Link key={l.href} href={l.href}><Card className="flex items-center gap-2 p-3 text-sm transition-colors hover:border-primary/50 [&_svg]:size-4 [&_svg]:text-primary">{l.icon}{l.label}</Card></Link>)}
      </div>
      <Section title="Aprobaciones" description="Acciones de un CEO sobre otro CEO requieren la aprobación de un tercer CEO. Nadie puede aprobar sus propias solicitudes." className="mb-4">
        <QueryState query={q}>
          {(list) => list.length === 0 ? <EmptyState title="No hay solicitudes" /> : (
            <ul className="divide-y divide-border">{list.map((a) => {
              const payload = (typeof a.payload === 'string' ? JSON.parse(a.payload) : a.payload) as { newGrade?: number };
              const own = a.requested_by_id === me.data?.user.id;
              return (
                <li key={a.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                  <Badge variant="outline">{ACTION[a.action] ?? a.action}</Badge>
                  <span className="font-medium">{a.target}</span>{payload.newGrade !== undefined && <span>→ {GRADE_LABEL[payload.newGrade]}</span>}
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">«{a.reason}» · solicitado por {a.requested_by} · {fmtDate(a.created_at)}</span>
                  {a.status === 'pending' ? (own ? <Badge variant="secondary">Tu solicitud (pendiente)</Badge> : <>
                    <ConfirmReason title="Aprobar solicitud" description="La acción se ejecutará en nombre del solicitante y quedará auditada con tu aprobación." trigger={<Button size="sm" variant="success">Aprobar</Button>} onConfirm={(note) => resolve.mutateAsync({ id: a.id, approve: true, note })} />
                    <ConfirmReason title="Rechazar solicitud" description="Quedará registrada la decisión." trigger={<Button size="sm" variant="outline">Rechazar</Button>} onConfirm={(note) => resolve.mutateAsync({ id: a.id, approve: false, note })} />
                  </>) : <Badge variant={a.status === 'approved' ? 'success' : 'secondary'}>{a.status} {a.resolved_by ? `· ${a.resolved_by}` : ''}</Badge>}
                </li>
              );
            })}</ul>
          )}
        </QueryState>
      </Section>
      <h2 className="mb-2 text-lg font-semibold">Dashboard ejecutivo</h2>
      <ExecutiveReport />
    </>
  );
}
