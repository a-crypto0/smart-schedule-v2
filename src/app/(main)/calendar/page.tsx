import { UnifiedCalendar } from "@/components/calendar/UnifiedCalendar";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ clients?: string; date?: string }>;
}) {
  const params = await searchParams;
  const initialClients = params.clients
    ? params.clients.split(",").filter(Boolean)
    : [];
  // "YYYY-MM-DD" 형식만 통과시켜 잘못된 입력으로 달력이 깨지지 않게 한다.
  const initialDate = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)
    ? params.date
    : undefined;
  return (
    <div className="h-[calc(100vh-56px)] flex flex-col">
      <UnifiedCalendar initialClients={initialClients} initialDate={initialDate} />
    </div>
  );
}
