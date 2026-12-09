// src/features/calendar/components/useMonthDelete.tsx
// "이달 삭제" — 현재 월 + 화면 필터에 걸린 근무·할 일을 한 번에 지우고, 10초 동안
// 되돌릴 수 있게 스냅샷을 들고 있는다(재등록은 서버가 겹침·한도를 다시 검증한다 — 새 id로 되살아난다).
// 근무·할 일 삭제는 따로 끝난다: 한쪽(또는 근무의 뒤 청크)만 실패하면 지운 것만 알리고 지운 것만 되돌린다(E68).
// 되돌리기 토스트가 JSX라 .tsx다.
"use client";
import toast from "react-hot-toast";
import { deleteSchedulesBatch, saveSchedulesBatch } from "@/services/schedule.service";
import { deleteTodosBatch, saveTodosBatch } from "@/services/todo.service";
import { matchesCalendarFilter } from "@/domain/schedule/calendarFilter";
import type { AppUser, Client, Schedule, ScheduleWriteInput, Todo, Worker } from "@/types";

interface Options {
  user: AppUser | null;
  canWriteSelectedClient: boolean;
  year: number;
  month: number;
  /**
   * 이번 달 근무 전체(구독이 받은 것 — 권한 필터는 걸지 않는다). 사회복지사는 `canWriteSelectedClient`가
   * 선택 대상자 전원의 담당을 요구하므로 권한 필터를 건 것과 결과가 같다.
   */
  monthlySchedules: Schedule[];
  todos: Todo[];
  clients: Client[];
  allWorkers: Worker[];
  selectedClientIds: string[];
  filterClients: string[];
  filterWorkers: string[];
  /** 서비스 필터 — 화면에서 걸러진 근무는 지우지 않는다. */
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

/** 한쪽(근무 또는 할 일)의 삭제 결과 — `done`은 앞에서부터 지운 건수(청크 단위). */
export interface MonthDeleteSide {
  target: number;
  done: number;
  failed: boolean;
}

export type MonthDeleteOutcome =
  | { kind: "done"; message: string }
  | { kind: "partial"; message: string }
  | { kind: "failed"; message: string };

/** 이달 삭제 결과 문구 — 지운 쪽과 못 지운 쪽을 건수로 나눠 말한다(E68). */
export function describeMonthDeleteOutcome(schedules: MonthDeleteSide, todos: MonthDeleteSide): MonthDeleteOutcome {
  const deleted = [
    schedules.done > 0 ? `근무 ${schedules.done}건` : null,
    todos.done > 0 ? `할 일 ${todos.done}건` : null,
  ].filter((part): part is string => part !== null);
  const notDeleted = [
    schedules.failed ? `근무 ${schedules.target - schedules.done}건` : null,
    todos.failed ? `할 일 ${todos.target - todos.done}건` : null,
  ].filter((part): part is string => part !== null);
  if (notDeleted.length === 0) return { kind: "done", message: "삭제 완료" };
  if (deleted.length === 0) return { kind: "failed", message: "삭제 중 오류가 발생했습니다." };
  return {
    kind: "partial",
    message: `${deleted.join("·")}은 지웠고 ${notDeleted.join("·")}은 지우지 못했습니다. 근무표를 확인해 주세요.`,
  };
}

type TodoSnapshot = Omit<Todo, "id" | "createdAt" | "updatedAt">;

async function restoreDeleted(schedules: ScheduleWriteInput[], todos: TodoSnapshot[]): Promise<void> {
  try {
    // 되돌림 표시 — 변경 이력에 새 근무가 아니라 되돌림으로 남는다(설계 D4-04). 새 id로 되살리는 것은 그대로(D10-04).
    if (schedules.length > 0) await saveSchedulesBatch(schedules.map((schedule) => ({ ...schedule, undo: true as const })));
    if (todos.length > 0) await saveTodosBatch(todos);
    toast.success("삭제한 데이터를 복구했습니다.");
  } catch {
    toast.error("복구 중 오류가 발생했습니다. 일부만 복구되었을 수 있으니 근무표를 확인해주세요.");
  }
}

/** 결과 토스트 — 지운 것이 있으면 10초 동안 그것만 되돌리는 단추를 붙인다. */
function showMonthDeleteOutcome(outcome: MonthDeleteOutcome, undo: () => Promise<void>): void {
  if (outcome.kind === "failed") {
    toast.error(outcome.message);
    return;
  }
  const show = outcome.kind === "done" ? toast.success : toast.error;
  show(
    (t) => (
      <span className="flex items-center gap-3">
        {outcome.message}
        <button
          type="button"
          className="shrink-0 font-semibold text-primary underline underline-offset-2"
          onClick={() => {
            toast.dismiss(t.id);
            void undo();
          }}
        >
          되돌리기
        </button>
      </span>
    ),
    { duration: 10000 },
  );
}

function snapshotSchedule(s: Schedule): ScheduleWriteInput {
  return {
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
  };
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
    // 화면 목록과 같은 3축 술어 — 화면에 없는 근무는 지우지 않는다.
    const filter = { clientIds: selectedClientIds, workerIds: filterWorkers, services: filterServices };
    const targetSchedules = monthlySchedules.filter((s) => matchesCalendarFilter(s, filter));
    // 인력·서비스로 좁힌 상태면 할 일은 건드리지 않는다(할 일에는 담당 인력·서비스 축이 없다).
    const targetTodos = filterWorkers.length > 0 || filterServices.length > 0
      ? []
      : todos.filter((t) => t.clientId != null && selectedClientIds.includes(t.clientId));

    const filterLabel = describeFilter(filterClients, filterWorkers, filterServices, clients, allWorkers);
    const msg = `${year}년 ${month}월 [${filterLabel}] 데이터를 삭제합니다.\n근무 ${targetSchedules.length}건${targetTodos.length > 0 ? ` · 할 일 ${targetTodos.length}건` : ""}`;
    if (!window.confirm(msg)) return;

    // 되돌리기용 스냅샷 — 지운 순서(청크 앞에서부터)와 같은 순서라 앞 `done`건이 지운 것이다.
    const scheduleSnapshots = targetSchedules.map(snapshotSchedule);
    const todoSnapshots: TodoSnapshot[] = targetTodos.map((t) => {
      const { id, createdAt, updatedAt, ...rest } = t;
      void id; void createdAt; void updatedAt;
      return { ...rest, updatedBy: user!.uid! };
    });

    const progress = { schedules: 0, todos: 0 };
    const [scheduleResult, todoResult] = await Promise.allSettled([
      deleteSchedulesBatch(targetSchedules.map((s) => s.id), (done) => { progress.schedules = done; }),
      deleteTodosBatch(targetTodos.map((t) => t.id), (done) => { progress.todos = done; }),
    ]);
    const schedules: MonthDeleteSide = {
      target: targetSchedules.length,
      done: scheduleResult.status === "fulfilled" ? targetSchedules.length : progress.schedules,
      failed: scheduleResult.status === "rejected",
    };
    const todoSide: MonthDeleteSide = {
      target: targetTodos.length,
      done: todoResult.status === "fulfilled" ? targetTodos.length : progress.todos,
      failed: todoResult.status === "rejected",
    };
    showMonthDeleteOutcome(
      describeMonthDeleteOutcome(schedules, todoSide),
      () => restoreDeleted(scheduleSnapshots.slice(0, schedules.done), todoSnapshots.slice(0, todoSide.done)),
    );
  };

  return { handleMonthDelete };
}
