'use client';
import { useState } from 'react';
import { ConfirmReason } from '@/components/confirm';
import { EmptyState, Mono, PageHeader, QueryState, Section } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect } from '@/components/ui/input';
import { fmtDate } from '@/lib/format';
import { useAction, useApi, useCan } from '@/lib/hooks';

interface Ids {
  links: { id: number; user_id: number; display_name: string; type: string; value: string; verified_method: string; verified_at: string; created_by: string | null }[];
  discordBotLinks: { discord_id: string; fivem_id: number | null; steam_id: string | null; used_at: string }[];
  legacyStaffweb: { steam: string; nickname: string; rangeStaff: number; idFiveM: string; steamNormalized: string | null; licenseNormalized: string | null }[];
}
const METHOD: Record<string, string> = { discord_oauth: 'Discord OAuth2', link_code: 'Código in-game', bridge: 'Bridge', admin_manual: 'Manual (administrador)' };

export default function IdentitiesPage() {
  const can = useCan();
  const q = useApi<Ids>(['identities'], '/identities');
  const staff = useApi<{ items: { id: number; displayName: string }[] }>(['staff'], can('identities.manage') ? '/staff' : null);
  const [f, setF] = useState({ userId: 0, type: 'license', value: '' });
  const link = useAction<Record<string, unknown>>({ path: '/identities', invalidate: [['identities']], success: 'Identidad vinculada', onSuccess: () => setF({ ...f, value: '' }) });
  const unlink = useAction<{ id: number; reason: string }>({ method: 'DELETE', path: (b) => `/identities/${b.id}`, invalidate: [['identities']], success: 'Identidad desvinculada' });
  return (
    <>
      <PageHeader title="Identidades vinculadas" description="Vínculos verificados entre cuentas internas y license, SteamID64, Discord y FiveM. Cada formato se normaliza; una identidad solo puede pertenecer a una cuenta." />
      <QueryState query={q}>
        {(d) => (
          <div className="grid gap-4">
            <Section title="Vínculos de cuentas internas">
              {d.links.length === 0 ? <EmptyState title="Sin vínculos" /> : (
                <ul className="divide-y divide-border text-sm">{d.links.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-2 py-2">
                    <a className="w-40 truncate font-medium hover:underline" href={`/staff/${l.user_id}`}>{l.display_name}</a>
                    <Badge variant="outline" className="w-20 justify-center">{l.type}</Badge><Mono>{l.value}</Mono>
                    <span className="text-xs text-muted-foreground">{METHOD[l.verified_method]} · {fmtDate(l.verified_at)}{l.created_by ? ` · por ${l.created_by}` : ''}</span>
                    {can('identities.manage') && <ConfirmReason title="Desvincular identidad" description="La cuenta perderá este vínculo." destructive trigger={<Button size="sm" variant="ghost" className="ml-auto">Desvincular</Button>} onConfirm={(reason) => unlink.mutateAsync({ id: l.id, reason })} />}
                  </li>
                ))}</ul>
              )}
            </Section>
            {can('identities.manage') && (
              <Section title="Vinculación manual" description="Solo cuando no sea posible el código in-game o Discord OAuth2. El valor se valida y normaliza; queda auditado. No puedes vincularte a ti mismo.">
                <div className="grid gap-2 sm:grid-cols-[220px_150px_1fr_auto] sm:items-end">
                  <Field label="Cuenta"><NativeSelect value={f.userId} onChange={(e) => setF({ ...f, userId: Number(e.target.value) })}><option value={0}>Selecciona…</option>{staff.data?.items.map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}</NativeSelect></Field>
                  <Field label="Tipo"><NativeSelect value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="license">license</option><option value="steam64">SteamID64 / hex</option><option value="discord">Discord</option><option value="fivem">fivem</option></NativeSelect></Field>
                  <Field label="Valor"><Input value={f.value} onChange={(e) => setF({ ...f, value: e.target.value.trim() })} /></Field>
                  <ConfirmReason title="Vincular identidad" description="Confirma que verificaste la titularidad por un medio fiable." trigger={<Button disabled={!f.userId || !f.value}>Vincular</Button>} onConfirm={(reason) => link.mutateAsync({ ...f, reason })} />
                </div>
              </Section>
            )}
            <div className="grid gap-4 lg:grid-cols-2">
              <Section title="Vinculaciones del bot de Discord (link_codes)" description="Solo lectura.">
                {d.discordBotLinks.length === 0 ? <EmptyState title="Sin registros" /> : <ul className="grid gap-1 text-xs">{d.discordBotLinks.map((b, i) => <li key={i}><Mono>{b.discord_id}</Mono> → steam <Mono>{b.steam_id ?? '—'}</Mono> · {fmtDate(b.used_at)}</li>)}</ul>}
              </Section>
              <Section title="Panel antiguo (staffweb)" description="Referencia legacy: no otorga acceso.">
                {d.legacyStaffweb.length === 0 ? <EmptyState title="Sin registros" /> : <ul className="grid gap-1 text-xs">{d.legacyStaffweb.map((s) => <li key={s.idFiveM}>{s.nickname} · steam <Mono>{s.steamNormalized ?? s.steam}</Mono> · license <Mono>{s.licenseNormalized ?? s.idFiveM}</Mono></li>)}</ul>}
              </Section>
            </div>
          </div>
        )}
      </QueryState>
    </>
  );
}
