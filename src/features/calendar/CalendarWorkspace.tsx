import { UnifiedCalendar } from "@/features/calendar/components/UnifiedCalendar";

export function CalendarWorkspace({
  initialClients,
  initialDate,
}: {
  initialClients: string[];
  initialDate?: string;
}) {
  return (
    <div className="flex h-[calc(100dvh-4rem)] flex-col md:h-screen">
      <UnifiedCalendar initialClients={initialClients} initialDate={initialDate} />
    </div>
  );
}
