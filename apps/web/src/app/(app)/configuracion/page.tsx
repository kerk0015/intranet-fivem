'use client';
import { useState } from 'react';
import { ConfirmReason } from '@/components/confirm';
import { PageHeader, QueryState, Section } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { Switch } from '@/components/ui/misc';
import { fmtDate, GRADE_LABEL } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

interface Setting { key: string; value: unknown; updated_at: string }
type Kind = { type: 'number'; min: number; max: number; unit?: string } | { type: 'boolean' } | { type: 'text' } | { type: 'grade' };
const DEFS: Record<string, { label: string; group: string; kind: Kind; help?: string }> = {
  'security.session_ttl_hours': { label: 'Duración máxima de sesión', group: 'Seguridad', kind: { type: 'number', min: 1, max: 168, unit: 'horas' } },
  'security.max_failed_attempts': { label: 'Intentos fallidos antes del bloqueo', group: 'Seguridad', kind: { type: 'number', min: 3, max: 20 } },
  'security.lockout_minutes': { label: 'Bloqueo inicial (se duplica en reincidencia)', group: 'Seguridad', kind: { type: 'number', min: 1, max: 1440, unit: 'min' } },
  'security.require_mfa_min_grade': { label: '2FA obligatoria desde', group: 'Seguridad', kind: { type: 'grade' }, help: 'Por política, como máximo desde Head Staff.' },
  'retention.connection_logs_days': { label: 'Retención del historial de accesos', group: 'Retención de datos', kind: { type: 'number', min: 7, max: 365, unit: 'días' } },
  'retention.ip_days': { label: 'Retención de IP cifradas', group: 'Retención de datos', kind: { type: 'number', min: 1, max: 90, unit: 'días' } },
  'retention.fivem_sessions_days': { label: 'Retención de conexiones de FiveM', group: 'Retención de datos', kind: { type: 'number', min: 7, max: 365, unit: 'días' } },
  'features.tickets_enabled': { label: 'Módulo de tickets', group: 'Funcionalidades', kind: { type: 'boolean' } },
  'features.calendar_enabled': { label: 'Calendario', group: 'Funcionalidades', kind: { type: 'boolean' } },
  'branding.server_name': { label: 'Nombre del servidor', group: 'General', kind: { type: 'text' } },
  'players.max_slots': { label: 'Capacidad máxima (si el bridge no la informa)', group: 'General', kind: { type: 'number', min: 0, max: 4096 } },
};

function SettingRow({ s }: { s: Setting }) {
  const def = DEFS[s.key];
  const parsed: unknown = typeof s.value === 'string' ? JSON.parse(s.value) : s.value;
  const [value, setValue] = useState<unknown>(parsed);
  const save = useAction<{ value: unknown; reason: string }>({ method: 'PUT', path: `/settings/${s.key}`, invalidate: [['settings']], success: 'Configuración guardada' });
  if (!def) return null;
  const k = def.kind;
  const changed = JSON.stringify(value) !== JSON.stringify(parsed);
  return (
    <div className="grid items-center gap-2 border-b border-border py-3 last:border-0 sm:grid-cols-[1fr_220px_auto]">
      <div><p className="text-sm font-medium">{def.label}</p><p className="text-xs text-muted-foreground">{def.help ?? s.key} · actualizado {fmtDate(s.updated_at)}</p></div>
      <div>
        {k.type === 'number' && <div className="flex items-center gap-2"><Input type="number" min={k.min} max={k.max} value={Number(value)} onChange={(e) => setValue(Number(e.target.value))} />{k.unit && <span className="text-xs text-muted-foreground">{k.unit}</span>}</div>}
        {k.type === 'boolean' && <Switch checked={Boolean(value)} onCheckedChange={setValue} aria-label={def.label} />}
        {k.type === 'text' && <Input value={String(value)} onChange={(e) => setValue(e.target.value)} />}
        {k.type === 'grade' && <NativeSelect value={Number(value)} onChange={(e) => setValue(Number(e.target.value))}>{[30, 50, 80].map((g) => <option key={g} value={g}>{GRADE_LABEL[g]}</option>)}</NativeSelect>}
      </div>
      <ConfirmReason title={`Cambiar «${def.label}»`} description="El cambio se aplica de inmediato y queda auditado." trigger={<Button size="sm" variant="outline" disabled={!changed}>Guardar</Button>} onConfirm={(reason) => save.mutateAsync({ value, reason })} />
    </div>
  );
}

export default function SettingsPage() {
  const q = useApi<Setting[]>(['settings'], '/settings');
  return (
    <>
      <PageHeader title="Configuración general" description="Políticas de seguridad, retención de datos y funcionalidades. Los secretos solo se gestionan por variables de entorno en el servidor." />
      <QueryState query={q}>
        {(list) => (
          <div className="grid gap-4">{[...new Set(Object.values(DEFS).map((d) => d.group))].map((g) => (
            <Section key={g} title={g}>{list.filter((s) => DEFS[s.key]?.group === g).map((s) => <SettingRow key={s.key} s={s} />)}</Section>
          ))}</div>
        )}
      </QueryState>
    </>
  );
}
