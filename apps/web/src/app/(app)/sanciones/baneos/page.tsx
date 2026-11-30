import { SanctionsList } from '@/components/sanctions-list';

export default function BansPage() {
  return <SanctionsList title="Baneos" description="Baneos de todas las fuentes (bm_bans, fivem_bans, bans), conservando su origen." fixedType="ban" />;
}
