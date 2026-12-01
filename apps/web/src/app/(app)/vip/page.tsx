'use client';
import { useState } from 'react';
import { EmptyState, PageHeader, QueryState, Section } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { fmtDate, fmtMoneyIC, fmtNumber } from '@/lib/format';
import { useApi } from '@/lib/hooks';

type VipRow = { id: number; identifier: string; type_vip: string; vipcoins: number; bank: number; armoryvip: number; vehicleshopvip: number; inventoryLimit: number; expiration: string | null; whenused: string | null };

function VipTable({ rows }: { rows: VipRow[] }) {
  const [now] = useState(() => Date.now());
  if (!rows.length) return <EmptyState title="Sin registros" />;
  const license = (s: string) => s.replace(/^license:/, '');
  return (
    <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
      <thead className="text-xs text-muted-foreground"><tr><th className="py-2 text-left">Jugador</th><th className="text-left">Tipo</th><th className="text-left">Monedas</th><th className="text-left">Banco IC</th><th className="text-left">Beneficios</th><th className="text-left">Vence</th></tr></thead>
      <tbody>{rows.map((r) => {
        const expired = r.expiration && new Date(r.expiration).getTime() < now;
        return (
          <tr key={r.id} className="border-t border-border">
            <td className="py-2"><a className="font-mono text-xs hover:underline" href={`/jugadores/${license(r.identifier)}`}>{license(r.identifier).slice(0, 14)}…</a></td>
            <td><Badge variant="violet">{r.type_vip}</Badge></td><td className="tabular-nums">{fmtNumber(r.vipcoins)}</td><td className="tabular-nums">{fmtMoneyIC(r.bank)}</td>
            <td className="space-x-1">{r.armoryvip ? <Badge variant="outline">Armería VIP</Badge> : null}{r.vehicleshopvip ? <Badge variant="outline">Concesionario VIP</Badge> : null}{r.inventoryLimit ? <Badge variant="outline">Inventario {r.inventoryLimit}</Badge> : null}</td>
            <td>{fmtDate(r.expiration)} {expired && <Badge variant="secondary">Vencido</Badge>}</td>
          </tr>
        );
      })}</tbody>
    </table></div>
  );
}

export default function VipPage() {
  const q = useApi<{ tropiVip: VipRow[]; nordVip: VipRow[]; vipLevels: { identifier: string; viplevel: number; vip_duration: number }[]; unredeemedCodes: Record<string, number> | null }>(['vip'], '/vip');
  return (
    <>
      <PageHeader title="VIP y beneficios" description="Beneficios VIP de los sistemas existentes. Los códigos canjeables son credenciales y nunca se muestran." />
      <QueryState query={q}>
        {(d) => (
          <div className="grid gap-4">
            {d.unredeemedCodes && <p className="text-sm text-muted-foreground">Códigos sin canjear — tropi_vip: <strong>{d.unredeemedCodes['tropi']}</strong> · tienda: <strong>{d.unredeemedCodes['store']}</strong> · nord: <strong>{d.unredeemedCodes['nord_store']}</strong></p>}
            <Section title="tropi_vip"><VipTable rows={d.tropiVip} /></Section>
            <Section title="nord_vip"><VipTable rows={d.nordVip} /></Section>
            <Section title="Niveles VIP (vip_players)">
              {d.vipLevels.length === 0 ? <EmptyState title="Sin registros" /> : <ul className="divide-y divide-border text-sm">{d.vipLevels.map((v) => <li key={v.identifier} className="flex justify-between py-1.5"><span className="font-mono text-xs">{v.identifier}</span><Badge variant="violet">Nivel {v.viplevel}</Badge></li>)}</ul>}
            </Section>
          </div>
        )}
      </QueryState>
    </>
  );
}
