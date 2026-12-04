'use client';
import { MAFIA_LEVELS } from '@intranet/shared';
import { ArrowLeft, Skull } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PageHeader, Section } from '@/components/common';
import { ConfirmReason } from '@/components/confirm';
import { PointsEditor, pointsPayload } from '@/components/mafia-admin';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/input';
import { useAction, useCan } from '@/lib/hooks';

const hexToRgb = (h: string) => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });

export default function NewMafiaPage() {
  const can = useCan();
  const router = useRouter();
  const [f, setF] = useState({ name: '', level: '1', days: '30', leader: '', primary: '#000000', secondary: '#000000', vehicles: '' });
  const [pts, setPts] = useState<Record<string, string>>({});
  const create = useAction<Record<string, unknown>>({
    path: '/mafias/mrv', invalidate: [['mafias']],
    success: 'Creación enviada al recurso de mafias. Aparecerá en la lista cuando FiveM confirme.', onSuccess: () => router.push('/mafias'),
  });
  const { points, errors } = pointsPayload(pts);
  const vehicles = f.vehicles.split(/[\s,]+/).map((v) => v.trim().toLowerCase()).filter(Boolean);
  const problems = [
    ...(!/^[A-Za-z0-9 _-]{2,40}$/.test(f.name) ? ['Nombre: 2 a 40 caracteres (letras, números, espacio, _ o -)'] : []),
    ...(f.leader && !/^[a-f0-9]{40}$/.test(f.leader) ? ['Jefe: identificador inválido (40 caracteres hex)'] : []),
    ...(!points['garage'] ? ['El garaje es obligatorio'] : []), ...(!points['inventory'] ? ['El inventario es obligatorio'] : []),
    ...(vehicles.some((v) => !/^[a-z0-9_]{2,32}$/.test(v)) ? ['Vehículos: modelos inválidos'] : []),
    ...(!(Number(f.days) >= 1 && Number(f.days) <= 3650) ? ['Vencimiento: 1 a 3650 días'] : []),
    ...errors,
  ];
  if (!can('mafias.create')) return <PageHeader title="Crear nueva mafia" description="No tienes permiso para crear mafias." />;
  return (
    <>
      <PageHeader title="Crear nueva mafia" description="Se crea en el recurso de mafias del servidor (mrv_mafias): registro, stashes de ox_inventory, garaje y puntos, igual que desde el menú del juego."
        actions={<Button variant="outline" size="sm" asChild><Link href="/mafias"><ArrowLeft /> Volver</Link></Button>} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Datos">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nombre (clave única)"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={40} /></Field>
            <Field label="Nivel"><NativeSelect value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}>{Object.entries(MAFIA_LEVELS).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</NativeSelect></Field>
            <Field label="Vencimiento (días)"><Input type="number" min={1} max={3650} value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} /></Field>
            <Field label="Jefe (identificador, opcional)"><Input value={f.leader} onChange={(e) => setF({ ...f, leader: e.target.value.trim().toLowerCase() })} className="font-mono text-xs" placeholder="users.identifier" /></Field>
            <Field label="Color primario de vehículos"><Input type="color" value={f.primary} onChange={(e) => setF({ ...f, primary: e.target.value })} className="h-9 w-20 p-1" /></Field>
            <Field label="Color secundario"><Input type="color" value={f.secondary} onChange={(e) => setF({ ...f, secondary: e.target.value })} className="h-9 w-20 p-1" /></Field>
          </div>
          <div className="mt-3"><Field label="Vehículos del garaje (modelos separados por coma)"><Textarea value={f.vehicles} onChange={(e) => setF({ ...f, vehicles: e.target.value })} placeholder="sultan, kuruma" /></Field></div>
        </Section>
        <Section title="Puntos en el mapa" description="Pega las coordenadas tal como las copias en el juego. Garaje e inventario son obligatorios.">
          <PointsEditor value={pts} onChange={setPts} />
        </Section>
      </div>
      {problems.length > 0 && <ul className="mt-4 list-disc pl-6 text-sm text-destructive">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      <ConfirmReason title={`Crear mafia «${f.name}»`} description="Se ejecuta en FiveM. Si el recurso de mafias no tiene instalado server/intranet_api.lua, la operación fallará y quedará registrada como fallida." loading={create.isPending}
        trigger={<Button className="mt-4" disabled={problems.length > 0}><Skull /> Crear mafia</Button>}
        onConfirm={(reason) => create.mutateAsync({
          name: f.name.trim(), level: Number(f.level), expirationDays: Number(f.days), leaderIdentifier: f.leader || null, points,
          vehicleColor: { primaryColor: hexToRgb(f.primary), secondaryColor: hexToRgb(f.secondary) }, vehicles, reason,
        })} />
    </>
  );
}
