import { CalendarWorkspace } from "@/features/calendar/CalendarWorkspace";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <CalendarWorkspace searchParams={await searchParams} />;
}
