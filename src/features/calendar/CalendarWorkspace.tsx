// src/features/calendar/CalendarWorkspace.tsx
import { parseCalendarLaunch } from "@/features/calendar/calendarLaunch";
import { UnifiedCalendar } from "@/features/calendar/components/UnifiedCalendar";

export function CalendarWorkspace({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const launch = parseCalendarLaunch(searchParams);
  return (
    // 모바일 높이 = 100dvh − 상단 헤더(4rem) − 하단 탭바(4rem + 안전영역).
    // 이 셋을 다 빼야 페이지가 세로로 밀리지 않고, 달력이 남은 높이를 전부 쓴다.
    <div className="flex h-[calc(100dvh-8rem-env(safe-area-inset-bottom))] flex-col md:h-screen">
      <UnifiedCalendar
        initialClients={launch.clients}
        initialDate={launch.date}
        initialScenarioId={launch.scenarioId}
        launchAction={launch.action}
      />
    </div>
  );
}
