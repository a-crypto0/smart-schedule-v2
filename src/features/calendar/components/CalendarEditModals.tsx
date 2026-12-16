// src/features/calendar/components/CalendarEditModals.tsx
// 근무·할일·주거코치 편집 모달 묶음 — UnifiedCalendar에서 마운트 JSX만 분리(동작 불변).
// CalendarBulkPanels·CalendarScenarioPanels와 같은 자리·같은 역할이다.
"use client";
import { ScheduleModal } from "@/features/calendar/modals/ScheduleModal";
import { TodoModal } from "@/features/calendar/modals/TodoModal";
import { HouseCoachModal } from "@/features/coach/HouseCoachModal";
import type { ScheduleEditorApi } from "@/services/schedule.service";
import type { ScheduleContent, TodoWrite } from "@/domain/schedule/undoPrecondition";
import type {
  Client, CoachModalState, HouseCoachConfig, Schedule, ScheduleModalState, Todo,
  TodoModalState, Worker,
} from "@/types";

interface Props {
  scheduleModal: ScheduleModalState;
  todoModal: TodoModalState;
  coachModal: CoachModalState;
  clients: Client[];
  workers: Worker[];
  coaches: Worker[];
  coachConfig: HouseCoachConfig | null;
  holidaySet: Set<string>;
  /** 달력이 받아 둔 이번 달 근무 — 근무 창의 가산 4h 캡·2인 짝·시니어 회차 미리보기용(선택한 대상자 것뿐) */
  monthlySchedules: Schedule[];
  /** 시나리오 모드면 스냅샷 편집기를 주입한다(실제 문서를 건드리지 않는다). */
  editorApi?: ScheduleEditorApi;
  canEditCoach: boolean;
  onCloseSchedule: () => void;
  onCloseTodo: () => void;
  onCloseCoach: () => void;
  /** 시나리오 모드에서는 실행취소 스택에 넣지 않는다(스냅샷은 세션 상태다). */
  onScheduleEdited?: (before: Schedule, written: ScheduleContent) => void;
  onTodoEdited: (before: Todo, written: TodoWrite) => void;
}

export function CalendarEditModals({
  scheduleModal, todoModal, coachModal, clients, workers, coaches, coachConfig,
  holidaySet, monthlySchedules, editorApi, canEditCoach,
  onCloseSchedule, onCloseTodo, onCloseCoach, onScheduleEdited, onTodoEdited,
}: Props) {
  return (
    <>
      <ScheduleModal
        state={scheduleModal}
        clients={clients}
        workers={workers}
        holidays={holidaySet}
        allMonthSchedules={monthlySchedules}
        editorApi={editorApi}
        onClose={onCloseSchedule}
        onEdited={onScheduleEdited}
      />
      <TodoModal state={todoModal} clients={clients} onClose={onCloseTodo} onEdited={onTodoEdited} />
      {canEditCoach && (
        <HouseCoachModal state={coachModal} coaches={coaches} config={coachConfig} onClose={onCloseCoach} />
      )}
    </>
  );
}
