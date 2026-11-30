import { PageHeader } from '@/components/common';
import { ExecutiveReport } from '@/components/executive';

export default function ReportsPage() {
  return (
    <>
      <PageHeader title="Informes ejecutivos" description="Indicadores agregados del periodo: jugadores, tickets, sanciones, movimientos del Staff, mafias y economía IC." />
      <ExecutiveReport />
    </>
  );
}
