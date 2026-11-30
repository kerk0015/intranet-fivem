'use client';
import { PageHeader, QueryState, Section } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { useApi } from '@/lib/hooks';

interface Int {
  discordOAuth: { configured: boolean; guildRequired: boolean; guildId: string | null };
  fivemBridge: { bridgeId: string; connected: boolean; ipAllowlist: string };
  fivemDatabase: { writesEnabled: boolean }; redis: string; geoip: boolean; discordBot: { configured: boolean; note: string }; note: string;
}

function Row({ label, ok, detail }: { label: string; ok: boolean; detail: string }) {
  return <li className="flex flex-wrap items-center gap-2 border-b border-border py-3 text-sm last:border-0"><span className="flex-1 font-medium">{label}</span><span className="text-xs text-muted-foreground">{detail}</span><Badge variant={ok ? 'success' : 'warning'}>{ok ? 'Configurado' : 'Pendiente'}</Badge></li>;
}

export default function IntegrationsPage() {
  const q = useApi<Int>(['integrations'], '/integrations');
  return (
    <>
      <PageHeader title="Integraciones" description="Estado de las integraciones externas. La configuración se realiza en el archivo .env del servidor (nunca desde la interfaz)." />
      <QueryState query={q}>
        {(d) => (
          <div className="grid gap-4">
            <Section title="Servicios">
              <ul>
                <Row label="Discord OAuth2 (inicio de sesión)" ok={d.discordOAuth.configured} detail={d.discordOAuth.guildRequired ? `Requiere pertenecer al servidor ${d.discordOAuth.guildId ?? ''}` : 'La pertenencia al servidor no otorga acceso'} />
                <Row label={`Bridge de FiveM (${d.fivemBridge.bridgeId})`} ok={d.fivemBridge.connected} detail={`${d.fivemBridge.connected ? 'Conectado' : 'Sin heartbeat'} · IP permitidas: ${d.fivemBridge.ipAllowlist}`} />
                <Row label="Escritura en la base de FiveM" ok={d.fivemDatabase.writesEnabled} detail={d.fivemDatabase.writesEnabled ? 'Habilitada (usuario SQL acotado)' : 'Deshabilitada: solo lectura (recomendado salvo autorización)'} />
                <Row label="Redis (caché, eventos y tiempo real)" ok={d.redis === 'redis'} detail={d.redis === 'redis' ? 'Conectado' : 'Modo memoria (no apto para producción)'} />
                <Row label="GeoIP local (país aproximado)" ok={d.geoip} detail="GeoLite2 u otra base local; nunca se consultan servicios externos" />
                <Row label="Bot de Discord (respuestas y bitácoras)" ok={d.discordBot.configured} detail={d.discordBot.note} />
              </ul>
            </Section>
            <p className="text-xs text-muted-foreground">{d.note}</p>
          </div>
        )}
      </QueryState>
    </>
  );
}
