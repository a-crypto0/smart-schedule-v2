// src/features/calendar/components/useCalendarDrag.ts
// 달력 드래그(근무/할일/주거코치 이동·복사) 오케스트레이션을 UnifiedCalendar에서 분리한 훅.
// 로직 무변 — 겹침·일일한도·연간한도 재검증 후 서버 쓰기 경로로 저장한다.
"use client";
import { useCallback, useMemo, useState } from "react";
import type { DragStartEvent, DragEndEvent } from "@dnd-kit/core";
import toast from "react-hot-toast";
import { createLiveScheduleEditorApi, type ScheduleEditorApi } from "@/services/schedule.service";
import { saveTodo } from "@/services/todo.service";
import { saveHouseCoachShift } from "@/services/house-coach.service";
import { checkWorkerOverlap, checkClientOverlap } from "@/domain/schedule/overlap";
import { calcWork, carryBreak, getDailyLimitHours, isDailyLimitHard, matchesDailyLimitScope } from "@/domain/schedule/workCalculation";
import { calcCareCoachAnnualStats } from "@/domain/client/carryover";
import { useValidationClientScope } from "@/features/calendar/components/useValidationClientScope";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import type { AppUser, Schedule, Todo, HouseCoachShift, Client } from "@/types";

export type ActiveDrag =
  | { type: "schedule"; item: Schedule }
  | { type: "todo"; item: Todo }
  | { type: "coach"; item: HouseCoachShift };

export function useCalendarDrag(params: {
  // 검증 조회 스코프(getValidationClientScope)를 만들려면 역할·팀까지 필요해 AppUser를 받는다.
  user: AppUser | null;
  canWriteSelectedClient: boolean;
  /** 주거코치 근무 편집 권한(관리자 전용) — false면 코치 카드 드래그 이동을 막는다. */
  canEditCoach: boolean;
  copyMode: boolean;
  holidaySet: Set<string>;
  clients: Client[];
  year: number;
  // 시나리오 편집 시 스냅샷 기반 쓰기로 주입 교체(기본은 실제 서버 경로)
  editorApi?: ScheduleEditorApi;
  // 시나리오 모드에선 근무만 스냅샷으로 이동 — 할일/주거코치 드래그는 실제 데이터라 막는다
  scenarioActive?: boolean;
}): {
  activeDrag: ActiveDrag | null;
  handleDragStart: (event: DragStartEvent) => void;
  handleDragEnd: (event: DragEndEvent) => Promise<void>;
} {
  const { user, canWriteSelectedClient, canEditCoach, copyMode, holidaySet, clients, year, editorApi, scenarioActive } = params;
  // 검증 조회는 rules 읽기 범위와 같은 스코프를 걸어야 한다. api는 useCallback deps에 들어가므로
  // 반드시 memo로 참조를 고정한다(매 렌더 새 객체면 드래그 핸들러가 통째로 재생성된다).
  const validationScope = useValidationClientScope(user, clients);
  const liveApi = useMemo(() => createLiveScheduleEditorApi(user, validationScope), [user, validationScope]);
  const api = editorApi ?? liveApi;
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const data = event.active.data.current as { type: "schedule" | "todo" | "coach"; item: Schedule | Todo | HouseCoachShift };
    setActiveDrag({ type: data.type, item: data.item } as ActiveDrag);
  }, []);

  const handleDragEnd = useCallback(async (event: DragEndEvent) => {
    setActiveDrag(null);
    const { active, over } = event;
    if (!over || !user || !canWriteSelectedClient) return;

    const drag = active.data.current as { type: string; item: Schedule & Todo & HouseCoachShift; sourceDate: string };
    const targetDate = (over.data.current as { date: string }).date;
    if (drag.sourceDate === targetDate) return;

    const copy = copyMode;
    const { id, createdAt, updatedAt, ...rest } = drag.item;
    void createdAt;
    void updatedAt;

    try {
      if (drag.type === "schedule") {
        const item = drag.item as Schedule;
        const validationSchedules = await api.fetchSchedulesForMutationScope({
          date: targetDate, clientId: item.clientId, workerIds: [item.workerId],
        });
        const targetDateSlots = validationSchedules.map((s) => ({
          date: s.date,
          startTime: s.startTime,
          endTime: s.endTime,
          isOvernightEnd: s.isOvernightEnd ?? false,
          workerId: s.workerId,
          clientId: s.clientId,
          service: s.service,
          id: s.id,
          pairSupport: s.pairSupport === true,
        }));

        // 2인 동시 지원 표시는 **이동**에서만 따라간다(같은 근무다). 복사는 새 근무라 표시를 빼고 만든다 —
        // 예외는 건마다 사람이 근무 창에서 체크한다.
        const keepPairSupport = !copy && item.pairSupport === true;
        const newSlot = {
          date: targetDate,
          startTime: item.startTime,
          endTime: item.endTime,
          isOvernightEnd: item.isOvernightEnd ?? false,
          workerId: item.workerId,
          clientId: item.clientId,
          service: item.service,
          id: copy ? undefined : id, // 이동 시 자기 자신 제외 (같은 날짜 복사본 방지)
          pairSupport: keepPairSupport,
        };

        const workerResult = checkWorkerOverlap(newSlot, targetDateSlots);
        if (workerResult.hasOverlap) { toast.error(workerResult.message); return; }

        const clientResult = checkClientOverlap(newSlot, targetDateSlots);
        if (clientResult.hasOverlap) { toast.error(clientResult.message); return; }

        // 지정 휴게는 이동·복사 모두 따라간다(시각이 그대로라 날짜만 바뀐다) — 미리보기 계산과
        // 저장이 같은 값을 써야 한도 판정이 서버와 어긋나지 않는다.
        const targetWork = {
          date: targetDate,
          startTime: item.startTime,
          endTime: item.endTime,
          service: item.service,
          isOvernightEnd: item.isOvernightEnd ?? false,
        };
        const keptBreak = carryBreak(item, targetWork);
        const calc = calcWork({ ...targetWork, ...keptBreak }, holidaySet);
        const limitH = getDailyLimitHours(item.service);
        if (limitH !== undefined) {
          const todayHours = validationSchedules
            .filter((schedule) =>
              schedule.id !== (copy ? undefined : id) &&
              matchesDailyLimitScope({ ...item, date: targetDate }, schedule)
            )
            .reduce((sum, schedule) => sum + (schedule.hours ?? 0), 0);
          if (todayHours + calc.effectiveHours > limitH) {
            const msg = `일일 ${limitH}시간을 초과합니다.`;
            if (isDailyLimitHard(item.service)) {
              toast.error(msg);
              return;
            }
            // 소프트 한도: 경고만 표시하고 저장은 진행 — hasWarning 플래그는 서버가 재산출한다.
            toast(msg, { icon: "⚠️" });
          }
        }
        if (copy && item.service === "돌봄코치") {
          const client = clients.find((entry) => entry.id === item.clientId);
          if (client) {
            const annualLimit = client.돌봄코치AnnualLimit ?? 240;
            const annualSchedules = await api.fetchCareCoachAnnualSchedules(year, item.clientId);
            const { remainingAnnual } = calcCareCoachAnnualStats(
              item.clientId,
              annualLimit,
              [],
              annualSchedules,
              year,
            );
            if (remainingAnnual - calc.effectiveHours < 0) {
              toast.error(`연간 한도 ${annualLimit}h를 초과합니다.`);
              return;
            }
          }
        }

        // 쓰기 계약(ScheduleWriteInput) 필드만 전송 — 시간·가산·작성자는 서버가 재산출한다.
        const scheduleData = rest as Omit<Schedule, "id" | "createdAt" | "updatedAt">;
        await api.saveSchedule({
          date: targetDate,
          clientId: scheduleData.clientId,
          service: scheduleData.service,
          workerId: scheduleData.workerId,
          startTime: scheduleData.startTime,
          endTime: scheduleData.endTime,
          note: scheduleData.note,
          ...(scheduleData.isOvernightEnd && { isOvernightEnd: true }),
          ...(keepPairSupport && { pairSupport: true }),
          ...keptBreak,
        }, copy ? undefined : id);
        if (item.pairSupport) {
          // 날짜를 옮기면 짝과 떨어진다 — 짝 근무는 그대로 있으니 사람이 확인해야 한다.
          toast(
            copy
              ? "2인 동시 지원 표시는 복사하지 않았습니다. 필요하면 근무 창에서 다시 체크하세요."
              : "2인 동시 지원 근무 1건만 옮겼습니다. 함께 지원하던 근무도 확인하세요.",
            { icon: "⚠️" },
          );
        }
      } else if (drag.type === "todo") {
        // 시나리오 모드에선 근무 스냅샷만 편집 — 할일은 실제 데이터라 이동을 막는다.
        if (scenarioActive) { toast("시나리오에서는 근무만 이동할 수 있어요.", { icon: "ℹ️" }); return; }
        await saveTodo({ ...(rest as Omit<Todo, "id" | "createdAt" | "updatedAt">), date: targetDate, updatedBy: user.uid }, copy ? undefined : id);
      } else if (drag.type === "coach") {
        if (scenarioActive) { toast("시나리오에서는 근무만 이동할 수 있어요.", { icon: "ℹ️" }); return; }
        if (!canEditCoach) { toast.error("주거코치 근무는 관리자만 수정할 수 있어요."); return; }
        await saveHouseCoachShift({ ...(rest as Omit<HouseCoachShift, "id" | "createdAt" | "updatedAt">), date: targetDate, updatedBy: user.uid }, copy ? undefined : id);
      }
      toast.success(copy ? "복사됐습니다." : "이동됐습니다.");
    } catch (error) {
      // 서버가 준 사유(겹침·한도·담당 아님 등)를 버리지 않고 그대로 보여준다.
      // 모달·실행취소 경로가 이미 쓰는 매핑을 공유한다.
      toast.error(scheduleErrorMessage(error, "저장 중 오류가 발생했습니다."));
    }
  }, [user, canWriteSelectedClient, canEditCoach, copyMode, holidaySet, clients, year, api, scenarioActive]);

  return { activeDrag, handleDragStart, handleDragEnd };
}
