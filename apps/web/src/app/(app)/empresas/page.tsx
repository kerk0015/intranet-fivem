import { FactionList } from '@/components/faction-list';

export default function BusinessesPage() {
  return <FactionList title="Empresas" description="Trabajos clasificados como empresas privadas." categories={['business']} />;
}
