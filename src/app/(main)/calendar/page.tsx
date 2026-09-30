import { CalendarWorkspace } from "@/features/calendar/CalendarWorkspace";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ clients?: string; date?: string; scenario?: string }>;
}) {
  const params = await searchParams;
  const initialClients = params.clients
    ? params.clients.split(",").filter(Boolean)
    : [];
  // "YYYY-MM-DD" 형식만 통과시켜 잘못된 입력으로 달력이 깨지지 않게 한다.
  const initialDate = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)
    ? params.date
    : undefined;
  return <CalendarWorkspace initialClients={initialClients} initialDate={initialDate} initialScenarioId={params.scenario} />;
}
