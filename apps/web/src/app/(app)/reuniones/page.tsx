import { CalendarView } from '@/components/calendar-view';

export default function MeetingsPage() {
  return <CalendarView title="Reuniones" description="Reuniones internas con convocatoria, confirmación de asistencia y acta." onlyType="meeting" />;
}
