import { SanctionsList } from '@/components/sanctions-list';

export default function WarningsPage() {
  return <SanctionsList title="Advertencias" description="Advertencias registradas en la tabla sanctions (bot de Discord). Las advertencias de users.warns se muestran en la ficha de cada jugador." fixedType="warn" />;
}
