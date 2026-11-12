// src/features/calendar/components/useMonthDelete.tsx
// "이달 삭제" — 현재 월 + 화면 필터에 걸린 근무·할 일을 한 번에 지우고, 10초 동안
// 되돌릴 수 있게 스냅샷을 들고 있는다(재등록은 서버가 겹침·한도를 다시 검증한다).
//
// UnifiedCalendar에서 분리(동작 불변). 되돌리기 토스트가 JSX라 .tsx다.
"use client";
import toast from "react-hot-toast";
import { deleteSchedulesBatch, saveSchedulesBatch } from "@/services/schedule.service";
import { deleteTodosBatch, saveTodosBatch } from "@/services/todo.service";
import { carryBreak } from "@/domain/schedule/workCalculation";
import type { AppUser, Client, Schedule, ScheduleWriteInput, Todo, Worker } from "@/types";

interface Options {
  user: AppUser | null;
  canWriteSelectedClient: boolean;
  year: number;
  month: number;
  /** 이번 달 근무 전체(권한 필터까지 반영된 것) */
  monthlySchedules: Schedule[];
  todos: Todo[];
  clients: Client[];
  allWorkers: Worker[];
  selectedClientIds: string[];
  filterClients: string[];
  filterWorkers: string[];
  /** 바우처(서비스) 필터 — 화면에서 걸러진 근무는 지우지 않는다. */
  filterServices: string[];
}

/** 확인 창에 보여줄 "무엇을 지우는지" 라벨 — 대상자 필터가 인력 필터보다 우선한다.
 *  바우처는 대상자·인력과 함께 걸 수 있어 앞 라벨을 대체하지 않고 뒤에 덧붙인다. */
function describeFilter(
  filterClients: string[],
  filterWorkers: string[],
  filterServices: string[],
  clients: Client[],
  allWorkers: Worker[],
): string {
  const scope = (() => {
    if (filterClients.length === 1) {
      return `대상자 "${clients.find((c) => c.id === filterClients[0])?.name ?? filterClients[0]}"`;
    }
    if (filterClients.length > 1) return `대상자 ${filterClients.length}명`;
    if (filterWorkers.length === 1) {
      return `지원인력 "${allWorkers.find((w) => w.id === filterWorkers[0])?.name ?? filterWorkers[0]}"`;
    }
    if (filterWorkers.length > 1) return `지원인력 ${filterWorkers.length}명`;
    return "전체";
  })();
  if (filterServices.length === 0) return scope;
  return `${scope} · 바우처 ${filterServices.length === 1 ? filterServices[0] : `${filterServices.length}종`}`;
}

export function useMonthDelete({
  user, canWriteSelectedClient, year, month,
  monthlySchedules, todos, clients, allWorkers,
  selectedClientIds, filterClients, filterWorkers, filterServices,
}: Options) {
  const handleMonthDelete = async () => {
    if (!canWriteSelectedClient) return;
    if (selectedClientIds.length === 0) {
      toast.error("대상자를 선택해주세요.");
      return;
    }
    const targetSchedules = monthlySchedules
      .filter((s) => selectedClientIds.includes(s.clientId))
      .filter((s) => filterWorkers.length === 0 || filterWorkers.includes(s.workerId))
      .filter((s) => filterServices.length === 0 || filterServices.includes(s.service));
    // 인력·바우처로 좁힌 상태면 할 일은 건드리지 않는다(할 일에는 담당 인력·바우처 축이 없다).
    const targetTodos = filterWorkers.length > 0 || filterServices.length > 0
      ? []
      : todos.filter((t) => t.clientId != null && selectedClientIds.includes(t.clientId));

    const filterLabel = describeFilter(filterClients, filterWorkers, filterServices, clients, allWorkers);
    const msg = `${year}년 ${month}월 [${filterLabel}] 데이터를 삭제합니다.\n근무 ${targetSchedules.length}건${targetTodos.length > 0 ? ` · 할 일 ${targetTodos.length}건` : ""}`;
    if (!window.confirm(msg)) return;

    // 되돌리기용 스냅샷 — 삭제 후 10초 안에 재등록할 수 있다(서버가 겹침·한도 재검증)
    const scheduleSnapshots: ScheduleWriteInput[] = targetSchedules.map((s) => ({
      date: s.date,
      clientId: s.clientId,
      service: s.service,
      workerId: s.workerId,
      startTime: s.startTime,
      endTime: s.endTime,
      note: s.note,
      ...(s.isOvernightEnd && { isOvernightEnd: true }),
      // 짝 둘 다 되살려야 하므로 표시도 함께 — 빠지면 되돌리기가 겹침으로 거부된다.
      ...(s.pairSupport && { pairSupport: true }),
      // 지정 휴게도 되살린다 — 빠지면 실근무가 늘어난 채로 재등록된다.
      ...carryBreak(s, s),
    }));
    const todoSnapshots = targetTodos.map((t) => {
      const { id, createdAt, updatedAt, ...rest } = t;
      void id; void createdAt; void updatedAt;
      return { ...rest, updatedBy: user!.uid! };
    });

    try {
      await Promise.all([
        deleteSchedulesBatch(targetSchedules.map((s) => s.id)),
        deleteTodosBatch(targetTodos.map((t) => t.id)),
      ]);
      toast.success(
        (t) => (
          <span className="flex items-center gap-3">
            삭제 완료
            <button
              type="button"
              className="shrink-0 font-semibold text-primary underline underline-offset-2"
              onClick={async () => {
                toast.dismiss(t.id);
                try {
                  if (scheduleSnapshots.length > 0) await saveSchedulesBatch(scheduleSnapshots);
                  if (todoSnapshots.length > 0) await saveTodosBatch(todoSnapshots);
                  toast.success("삭제한 데이터를 복구했습니다.");
                } catch {
                  toast.error("복구 중 오류가 발생했습니다. 일부만 복구되었을 수 있으니 달력을 확인해주세요.");
                }
              }}
            >
              되돌리기
            </button>
          </span>
        ),
        { duration: 10000 },
      );
    } catch {
      toast.error("삭제 중 오류가 발생했습니다.");
    }
  };

  return { handleMonthDelete };
}
