// src/features/calendar/components/CalendarOverlays.tsx
// 달력 위에 뜨는 것 — 도움말, 다른 팀 근무표, 날짜 칸 메뉴, 근무·할 일·주거코치 편집 창, 끌기 미리보기.
// UnifiedCalendar에서 마운트 JSX만 분리(동작 불변). 자리는 달력 본문(.calendar-root)의 끝 그대로이고,
// 열림 상태는 useCalendarPanels가 갖는다. CalendarBulkPanels·CalendarScenarioPanels와 같은 역할이다.
"use client";
import { DragOverlay } from "@dnd-kit/core";
import { GlossaryModal } from "@/features/calendar/help/GlossaryModal";
import { CalendarEditModals } from "@/features/calendar/components/CalendarEditModals";
import { DateActionMenu } from "@/features/calendar/components/DateActionMenu";
import { WorkerScheduleViewer } from "@/features/calendar/components/WorkerScheduleViewer";
import { HouseCoachCard } from "@/features/calendar/components/cards/HouseCoachCard";
import { ScheduleCard } from "@/features/calendar/components/cards/ScheduleCard";
import { TodoCard } from "@/features/calendar/components/cards/TodoCard";
import type { CalendarData } from "@/features/calendar/components/useCalendarData";
import type { ActiveDrag } from "@/features/calendar/components/useCalendarDrag";
import type { CalendarPanels } from "@/features/calendar/components/useCalendarPanels";
import type { CalendarPermissions } from "@/features/calendar/components/useCalendarPermissions";
import type { CalendarViewModel } from "@/features/calendar/components/useCalendarViewModel";
import type { ScheduleEditorApi } from "@/services/schedule.service";
import type { ScheduleContent, TodoWrite } from "@/domain/schedule/undoPrecondition";
import type { Schedule, Todo } from "@/types";

interface Props {
  year: number;
  month: number;
  panels: Pick<CalendarPanels,
    | "showGlossary" | "setShowGlossary" | "showWorkerSchedule" | "setShowWorkerSchedule" | "actionMenu" | "setActionMenu"
    | "scheduleModal" | "setScheduleModal" | "todoModal" | "setTodoModal" | "coachModal" | "setCoachModal">;
  permissions: Pick<CalendarPermissions, "canWriteSelectedClient" | "canEditCoach" | "canOpenWorkerSchedule">;
  data: Pick<CalendarData, "clients" | "workers" | "coaches" | "coachConfig" | "holidaySet">;
  /** 이번 달 근무(근무 창의 미리보기용)와 끌기 미리보기 카드의 이름·색 */
  model: Pick<CalendarViewModel, "monthlySchedules" | "scheduleNameMode" | "workerColorsForCards" | "todoColorByClient" | "todoClientColorMap">;
  /** 시나리오 모드면 스냅샷 편집기를 주입한다(실제 문서를 건드리지 않는다). */
  editorApi?: ScheduleEditorApi;
  onDateAction: (type: "schedule" | "todo" | "coach") => void;
  /** 시나리오 모드에서는 실행 취소 스택에 넣지 않는다(스냅샷은 세션 상태다). */
  onScheduleEdited?: (before: Schedule, written: ScheduleContent) => void;
  onTodoEdited: (before: Todo, written: TodoWrite) => void;
  activeDrag: ActiveDrag | null;
  /** 끌어 놓으면 복사한다 — 미리보기 카드에 "복사" 표시를 붙인다. */
  copyMode: boolean;
}

export function CalendarOverlays({
  year, month, panels, permissions, data, model, editorApi,
  onDateAction, onScheduleEdited, onTodoEdited, activeDrag, copyMode,
}: Props) {
  const { canWriteSelectedClient, canEditCoach, canOpenWorkerSchedule } = permissions;
  const { actionMenu, setActionMenu, setScheduleModal, setTodoModal, setCoachModal } = panels;

  return (
    <>
      {/* 도움말·용어 안내 — 전 역할 접근 */}
      <GlossaryModal isOpen={panels.showGlossary} onClose={() => panels.setShowGlossary(false)} />
      {panels.showWorkerSchedule && canOpenWorkerSchedule && (
        <WorkerScheduleViewer workers={data.workers} year={year} month={month} onClose={() => panels.setShowWorkerSchedule(false)} />
      )}

      {actionMenu && canWriteSelectedClient && (
        <div className="no-print"><DateActionMenu
          date={actionMenu.date}
          x={actionMenu.x}
          y={actionMenu.y}
          allowCoach={canEditCoach}
          onSelect={onDateAction}
          onClose={() => setActionMenu(null)}
        /></div>
      )}

      {canWriteSelectedClient && (
        <CalendarEditModals
          scheduleModal={panels.scheduleModal}
          todoModal={panels.todoModal}
          coachModal={panels.coachModal}
          clients={data.clients}
          workers={data.workers}
          coaches={data.coaches}
          coachConfig={data.coachConfig}
          holidaySet={data.holidaySet}
          monthlySchedules={model.monthlySchedules}
          editorApi={editorApi}
          canEditCoach={canEditCoach}
          onCloseSchedule={() => setScheduleModal((s) => ({ ...s, isOpen: false }))}
          onCloseTodo={() => setTodoModal((s) => ({ ...s, isOpen: false }))}
          onCloseCoach={() => setCoachModal((s) => ({ ...s, isOpen: false }))}
          onScheduleEdited={onScheduleEdited}
          onTodoEdited={onTodoEdited}
        />
      )}

      <DragOverlay dropAnimation={null}>
        {activeDrag && (
          <div className="relative opacity-90 pointer-events-none">
            {activeDrag.type === "schedule" && (
              <ScheduleCard schedule={activeDrag.item} onClick={() => {}} nameMode={model.scheduleNameMode} workerColors={model.workerColorsForCards} />
            )}
            {activeDrag.type === "todo" && (
              <TodoCard todo={activeDrag.item} onClick={() => {}} onToggle={() => {}} colorByClient={model.todoColorByClient} clientColorMap={model.todoClientColorMap} />
            )}
            {activeDrag.type === "coach" && (
              <HouseCoachCard shift={activeDrag.item} onClick={() => {}} />
            )}
            {copyMode && (
              <span className="absolute -top-1 -right-1 bg-green-500 text-white text-xs font-bold rounded-full px-1 leading-4">
                복사
              </span>
            )}
          </div>
        )}
      </DragOverlay>
    </>
  );
}
