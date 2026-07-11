// src/components/calendar/useScheduleDragDrop.ts
// UnifiedCalendar의 드래그앤드롭(근무/할일/주거코치 이동·복사)을 분리한 훅.
// dnd-kit 센서 구성, 복사 모드(데스크톱 Ctrl/Meta 누름 + 터치 토글), 드래그 시작/종료
// 핸들러를 소유한다. 이동/복사 저장은 서버 쓰기 경로를 거치며, 근무는 저장 전
// scheduleValidation으로 겹침·한도·연간을 서버와 동일하게 사전 검증한다.
"use client";
import { useCallback, useEffect, useState } from "react";
import {
  MouseSensor, TouchSensor, useSensor, useSensors,
  type DragStartEvent, type DragEndEvent,
} from "@dnd-kit/core";
import toast from "react-hot-toast";
import { saveSchedule, fetchSchedulesForMutationDate, fetchSchedulesForYearValidation } from "@/services/schedule.service";
import { saveTodo } from "@/services/todo.service";
import { saveHouseCoachShift, fetchHouseCoachShiftsForMutationDate } from "@/services/house-coach.service";
import { calcWork } from "@/utils/workCalculation";
import { validateSchedule, houseCoachShiftToWorkerSlot } from "@/utils/scheduleValidation";
import { calcCareCoachUsedHours, resolveCareCoachAnnualLimit } from "@/utils/scheduleMutation";
import type { AppUser, Client, HouseCoachShift, Schedule, Todo } from "@/types";

export type ActiveDrag =
  | { type: "schedule"; item: Schedule }
  | { type: "todo"; item: Todo }
  | { type: "coach"; item: HouseCoachShift };

export interface ScheduleDragDrop {
  sensors: ReturnType<typeof useSensors>;
  activeDrag: ActiveDrag | null;
  /** 데스크톱 Ctrl/Meta 누름 또는 터치 복사 토글 중 하나라도 켜지면 복사. */
  copyMode: boolean;
  copyToggle: boolean;
  setCopyToggle: React.Dispatch<React.SetStateAction<boolean>>;
  handleDragStart: (event: DragStartEvent) => void;
  handleDragEnd: (event: DragEndEvent) => Promise<void>;
}

export function useScheduleDragDrop(
  { user, canWriteSelectedClient, holidaySet, clients, year }: {
    user: AppUser | null;
    canWriteSelectedClient: boolean;
    holidaySet: Set<string>;
    clients: Client[];
    year: number;
  },
): ScheduleDragDrop {
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [isCopyMode, setIsCopyMode] = useState(false); // 데스크톱 Ctrl/Meta 누름
  const [copyToggle, setCopyToggle] = useState(false);  // 터치용 "복사 모드" 토글
  const copyMode = isCopyMode || copyToggle;

  // 마우스: 8px 이동 후 드래그 시작. 터치: 250ms 롱프레스 — 짧은 스와이프는 스크롤로 통과
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.key === "Control" || e.key === "Meta") setIsCopyMode(true); };
    const up = (e: KeyboardEvent) => { if (e.key === "Control" || e.key === "Meta") setIsCopyMode(false); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);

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
        // 겹침·한도 검사 데이터: 대상 날짜 ±1일 근무 + 본인 주거코치 근무(서버와 동일).
        const [validationSchedules, coachShifts] = await Promise.all([
          fetchSchedulesForMutationDate(targetDate),
          fetchHouseCoachShiftsForMutationDate(targetDate),
        ]);

        const calc = calcWork({
          date: targetDate,
          startTime: item.startTime,
          endTime: item.endTime,
          service: item.service,
          isOvernightEnd: item.isOvernightEnd ?? false,
        }, holidaySet);

        // 돌봄코치 연간(이동·복사 모두, 서버 기준) — 이동은 본인 제외, 복사는 신규라 미제외.
        let careCoach: { annualLimit: number; usedHours: number } | undefined;
        if (item.service === "돌봄코치") {
          const client = clients.find((entry) => entry.id === item.clientId);
          if (client) {
            const annualSchedules = await fetchSchedulesForYearValidation(year);
            careCoach = {
              annualLimit: resolveCareCoachAnnualLimit(client),
              usedHours: calcCareCoachUsedHours(
                item.clientId,
                annualSchedules.filter((s) => s.id !== (copy ? undefined : id)),
              ),
            };
          }
        }

        const validation = validateSchedule({
          candidate: {
            id: copy ? undefined : id, // 이동 시 자기 자신 제외 (같은 날짜 복사본 방지)
            date: targetDate,
            startTime: item.startTime,
            endTime: item.endTime,
            isOvernightEnd: item.isOvernightEnd ?? false,
            workerId: item.workerId,
            clientId: item.clientId,
            service: item.service,
          },
          effectiveHours: calc.effectiveHours,
          existing: validationSchedules,
          extraWorkerSlots: coachShifts.map(houseCoachShiftToWorkerSlot),
          careCoach,
        });
        if (!validation.ok) { toast.error(validation.hardError!.message); return; }
        // 소프트 한도: 경고만 표시하고 저장은 진행 — hasWarning 플래그는 서버가 재산출한다.
        for (const w of validation.warnings) toast(w.message, { icon: "⚠️" });

        // 쓰기 계약(ScheduleWriteInput) 필드만 전송 — 시간·가산·작성자는 서버가 재산출한다.
        const scheduleData = rest as Omit<Schedule, "id" | "createdAt" | "updatedAt">;
        await saveSchedule({
          date: targetDate,
          clientId: scheduleData.clientId,
          service: scheduleData.service,
          workerId: scheduleData.workerId,
          startTime: scheduleData.startTime,
          endTime: scheduleData.endTime,
          note: scheduleData.note,
          ...(scheduleData.isOvernightEnd && { isOvernightEnd: true }),
        }, copy ? undefined : id);
      } else if (drag.type === "todo") {
        await saveTodo({ ...(rest as Omit<Todo, "id" | "createdAt" | "updatedAt">), date: targetDate, updatedBy: user.uid }, copy ? undefined : id);
      } else if (drag.type === "coach") {
        await saveHouseCoachShift({ ...(rest as Omit<HouseCoachShift, "id" | "createdAt" | "updatedAt">), date: targetDate, updatedBy: user.uid }, copy ? undefined : id);
      }
      toast.success(copy ? "복사됐습니다." : "이동됐습니다.");
    } catch {
      toast.error("저장 중 오류가 발생했습니다.");
    }
  }, [user, canWriteSelectedClient, copyMode, holidaySet, clients, year]);

  return { sensors, activeDrag, copyMode, copyToggle, setCopyToggle, handleDragStart, handleDragEnd };
}
