import { UnifiedCalendar } from "@/components/calendar/UnifiedCalendar";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ clients?: string }>;
}) {
  const params = await searchParams;
  const initialClients = params.clients
    ? params.clients.split(",").filter(Boolean)
    : [];
  return (
    <div className="h-[calc(100vh-56px)] flex flex-col">
      <UnifiedCalendar initialClients={initialClients} />
    </div>
  );
}
