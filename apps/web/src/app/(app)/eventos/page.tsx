import { CalendarView } from '@/components/calendar-view';

export default function EventsPage() {
  return <CalendarView title="Eventos" description="Eventos IC programados por el equipo de Eventos." onlyType="ic_event" />;
}
