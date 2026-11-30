import { FactionList } from '@/components/faction-list';

export default function PublicDepartmentsPage() {
  return <FactionList title="Departamentos" description="Organizaciones públicas: departamentos gubernamentales y servicios de emergencia." categories={['government', 'emergency']} />;
}
