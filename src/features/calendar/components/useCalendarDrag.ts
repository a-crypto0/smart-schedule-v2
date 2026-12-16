// src/features/calendar/components/useCalendarDrag.ts
// 달력 드래그(근무/할일/주거코치 이동·복사) 오케스트레이션을 UnifiedCalendar에서 분리한 훅.
// 근무는 근무 창과 같은 판정(`validateScheduleSave` — 서버 `checkScheduleWrite`를 화면 데이터로, 사회복지사는 서버 사전 판정 `api.serverCheck`)을
// 통과한 뒤 서버 쓰기 경로로 저장한다.
// 시나리오(쓰기 대상이 스냅샷)에서는 배정할 수 없는 인력만 막지 않고 옮긴 뒤 경고한다(사용자 결정 2026-11-18 — 반영 때 서버가 막는다).
// 실제 근무를 옮기거나 복사하면 실행 취소 스택에 넣는다(설계 D9-02) — 옮긴 근무·할 일은 직전 문서, 복사한 근무는 서버가 준 새 id.
// 시나리오·주거코치 근무·할 일 복사는 넣지 않는다(시나리오는 스택이 없고, 나머지 둘은 되돌릴 경로가 없다).
"use client";
import { useCallback, useMemo, useState } from "react";
import type { DragStartEvent, DragEndEvent } from "@dnd-kit/core";
import toast from "react-hot-toast";
import { createLiveScheduleEditorApi, type ScheduleEditorApi } from "@/services/schedule.service";
import { saveTodo } from "@/services/todo.service";
import { saveHouseCoachShift } from "@/services/house-coach.service";
import {
  needsCareCoachAnnualSchedules,
  scheduleWriteEditorOf,
  validateScheduleSave,
  type ScheduleSaveInput,
  type ScheduleSaveValidation,
} from "@/domain/schedule/scheduleSaveValidation";
import { newScheduleWriteInput, resavedScheduleWriteInput } from "@/domain/schedule/scheduleWriteInput";
import { useValidationClientScope } from "@/features/calendar/components/useValidationClientScope";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import type { UndoEntry } from "@/features/calendar/components/useUndoStack";
import type { AppUser, Schedule, Todo, HouseCoachShift, Client, Worker } from "@/types";

export type ActiveDrag =
  | { type: "schedule"; item: Schedule }
  | { type: "todo"; item: Todo }
  | { type: "coach"; item: HouseCoachShift };

/**
 * 끌어 놓기 전 판정. 사회복지사의 실제 근무표(`api.serverCheck`)는 서버 사전 판정이다 — 끌기는 2인 짝을 찾지 않으므로 화면은 아무것도
 * 읽지 않고, 연간 누계도 서버가 읽는다(3-4 3-b · 계획 5.3). 사전 판정이 실패하면 막지 않는다(저장 트랜잭션이 최종 판정).
 * 관리자·시나리오는 화면 판정 — 이 대상자와 이 근무자의 그날을 읽는다.
 */
async function precheckDrop(
  api: ScheduleEditorApi,
  request: Omit<ScheduleSaveInput, "schedules" | "careCoachAnnualSchedules">,
  copy: boolean,
): Promise<ScheduleSaveValidation> {
  const { item } = request;
  if (api.serverCheck) return api.serverCheck.validate({ ...request, schedules: [], careCoachAnnualSchedules: null });
  const schedules = await api.fetchSchedulesForMutationScope({ date: item.date, clientId: item.clientId, workerIds: [item.workerId] });
  const input: ScheduleSaveInput = { ...request, schedules, careCoachAnnualSchedules: null };
  const check = validateScheduleSave(input);
  // 돌봄코치 연간 한도는 **복사만** 누계를 읽어 본다 — 복사는 새 근무라 누계가 늘고, 이동은 같은 근무를 옮길 뿐이라
  // 같은 해 안에서는 누계가 그대로다(해를 넘기는 이동은 서버가 판정한다). 읽기는 다른 판정을 모두 통과했을 때만.
  if (!check.ok || !copy || !needsCareCoachAnnualSchedules(item)) return check;
  const annual = await api.fetchCareCoachAnnualSchedules(Number(item.date.slice(0, 4)), item.clientId);
  return validateScheduleSave({ ...input, careCoachAnnualSchedules: annual });
}

export function useCalendarDrag(params: {
  // 검증 조회 스코프(getValidationClientScope)를 만들려면 역할·팀까지 필요해 AppUser를 받는다.
  user: AppUser | null;
  canWriteSelectedClient: boolean;
  /** 주거코치 근무 편집 권한(관리자 전용) — false면 코치 카드 드래그 이동을 막는다. */
  canEditCoach: boolean;
  copyMode: boolean;
  holidaySet: Set<string>;
  clients: Client[];
  /** 배정 판정(역할·활성·담당)용 인력 목록 — 근무 창과 같은 목록 */
  workers: Worker[];
  // 시나리오 편집 시 스냅샷 기반 쓰기로 주입 교체(기본은 실제 서버 경로)
  editorApi?: ScheduleEditorApi;
  // 시나리오 모드에선 근무만 스냅샷으로 이동 — 할일/주거코치 드래그는 실제 데이터라 막는다
  scenarioActive?: boolean;
  /** 실제 근무에 쓴 끌기를 실행 취소 스택에 넣는다 — 시나리오에서는 넘기지 않는다(`api.target`도 함께 본다). */
  onUndoable?: (entry: UndoEntry) => void;
}): {
  activeDrag: ActiveDrag | null;
  handleDragStart: (event: DragStartEvent) => void;
  handleDragEnd: (event: DragEndEvent) => Promise<void>;
} {
  const { user, canWriteSelectedClient, canEditCoach, copyMode, holidaySet, clients, workers, editorApi, scenarioActive, onUndoable } = params;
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
        const editor = scheduleWriteEditorOf(user);
        if (!editor) return;
        // 2인 동시 지원 표시는 **이동**에서만 따라간다(같은 근무다). 복사는 새 근무라 표시를 빼고 만든다 —
        // 예외는 건마다 사람이 근무 창에서 체크한다.
        const write = copy ? newScheduleWriteInput(item, targetDate) : resavedScheduleWriteInput(item, targetDate);
        // 판정은 근무 창·서버와 같은 함수다(A5-052) — 이동은 자기 자신(수정 전 문서)을 빼고 본다.
        const check = await precheckDrop(api, {
          item: copy ? write : { ...write, id },
          ...(!copy && { previous: item }),
          workerName: item.workerName,
          editor,
          clients,
          workers,
          holidaySet,
          flagPairPartners: false,
          invalidAssignment: api.target === "scenario" ? "warn" : "block",
        }, copy);
        if (!check.ok) { toast.error(check.message); return; }
        // 소프트 일일 한도는 경고만 하고 저장한다 — hasWarning 표시는 서버가 다시 정한다.
        for (const warning of check.warnings) toast(warning, { icon: "⚠️" });

        // 쓰기 계약(ScheduleWriteInput) 필드만 전송 — 시간·가산·작성자는 서버가 재산출한다.
        const savedId = await api.saveSchedule(write, copy ? undefined : id);
        if (api.target !== "scenario") {
          // 이동은 직전 문서(2인 표시 포함)를 다시 저장해 되돌리고, 복사는 새 id를 지운다 — id를 모르면(예전 서버) 넣지 않는다.
          if (!copy) onUndoable?.({ kind: "schedule", before: item, written: write });
          else if (typeof savedId === "string") {
            onUndoable?.({ kind: "created", id: savedId, written: write, label: `${item.clientName} · ${targetDate}` });
          }
        }
        if (item.pairSupport) {
          // 날짜를 옮기면 짝과 떨어진다 — 짝 근무는 그대로 있으니 사람이 확인해야 한다.
          toast(
            copy
              ? "2인 동시 지원 표시는 복사하지 않았습니다. 필요하면 근무 창에서 다시 체크하세요."
              : "2인 동시 지원 근무 1건만 옮겼습니다. 함께 지원하던 근무도 확인하세요.",
            { icon: "⚠️" },
          );
        }
        // 시나리오에 배정할 수 없는 인력의 근무를 넣었다 — "시나리오에 넣었습니다. 다만 …"이 성공 안내를 대신한다.
        if (check.assignmentWarnings.length > 0) {
          for (const warning of check.assignmentWarnings) toast(warning, { icon: "⚠️", duration: 8000 });
          return;
        }
      } else if (drag.type === "todo") {
        // 시나리오 모드에선 근무 스냅샷만 편집 — 할일은 실제 데이터라 이동을 막는다.
        if (scenarioActive) { toast("시나리오에서는 근무만 이동할 수 있어요.", { icon: "ℹ️" }); return; }
        const todoWrite = { ...(rest as Omit<Todo, "id" | "createdAt" | "updatedAt">), date: targetDate, updatedBy: user.uid };
        await saveTodo(todoWrite, copy ? undefined : id);
        if (!copy) onUndoable?.({ kind: "todo", before: drag.item as Todo, written: todoWrite });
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
  }, [user, canWriteSelectedClient, canEditCoach, copyMode, holidaySet, clients, workers, api, scenarioActive, onUndoable]);

  return { activeDrag, handleDragStart, handleDragEnd };
}
