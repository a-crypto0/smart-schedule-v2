import { UnifiedCalendar } from "@/features/calendar/components/UnifiedCalendar";

export function CalendarWorkspace({
  initialClients,
  initialDate,
  initialScenarioId,
}: {
  initialClients: string[];
  initialDate?: string;
  initialScenarioId?: string;
}) {
  return (
    // 모바일 높이 = 100dvh − 상단 헤더(4rem) − 하단 탭바(4rem + 안전영역).
    // 이 셋을 다 빼야 페이지가 세로로 밀리지 않고, 달력이 남은 높이를 전부 쓴다.
    <div className="flex h-[calc(100dvh-8rem-env(safe-area-inset-bottom))] flex-col md:h-screen">
      <UnifiedCalendar initialClients={initialClients} initialDate={initialDate} initialScenarioId={initialScenarioId} />
    </div>
  );
}
