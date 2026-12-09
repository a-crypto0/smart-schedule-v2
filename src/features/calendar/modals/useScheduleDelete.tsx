// src/features/calendar/modals/useScheduleDelete.tsx
// 근무 창의 삭제 — 권한·담당 확인 → 확인 창 → 저장과 같은 잠금(`runLocked`)으로 지우고, 8초 동안 '되돌리기' 토스트를 띄운다.
// 되돌리기는 같은 근무를 쓰기 계약(`resavedScheduleWriteInput` — 2인 지원 표시 유지, 메모 없는 옛 문서는 빈 메모)으로
// 다시 보내 서버가 겹침·한도를 재검증한다. ScheduleModal 안에 있던 것을 옮겼다(동작 불변, A5-052). 토스트가 JSX라 .tsx다.
"use client";
import toast from "react-hot-toast";
import { isAssignedToClient } from "@/domain/access/permissions";
import { canEditScheduling } from "@/domain/access/roles";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import { resavedScheduleWriteInput } from "@/domain/schedule/scheduleWriteInput";
import type { ScheduleEditorApi } from "@/services/schedule.service";
import type { AppUser, Client, Schedule } from "@/types";
import type { ScheduleFormErrors } from "@/features/calendar/modals/ScheduleForm";

interface Params {
  user: AppUser | null;
  api: ScheduleEditorApi;
  /** 수정 중인 근무 — 추가 창이면 null(삭제 없음) */
  editing: Schedule | null;
  clients: Client[];
  /** 저장과 같은 잠금 — 지우는 동안 저장·취소·삭제가 함께 잠긴다. */
  isSaving: boolean;
  runLocked: (task: () => Promise<void>) => Promise<void>;
  setErrors: (errors: ScheduleFormErrors) => void;
  onClose: () => void;
}

export function useScheduleDelete({ user, api, editing, clients, isSaving, runLocked, setErrors, onClose }: Params) {
  const deleteWithUndo = async (data: Schedule) => {
    // 되돌리기용 스냅샷 — 삭제 후 8초 안에 같은 내용으로 재등록할 수 있다(서버가 겹침·한도 재검증).
    // 같은 근무를 다시 저장하는 경로라 2인 동시 지원 표시를 싣는다.
    const snapshot = resavedScheduleWriteInput(data);
    try {
      await api.deleteSchedule(data.id);

      toast.success(
        (t) => (
          <span className="flex items-center gap-3">
            삭제됐습니다.
            <button
              type="button"
              className="shrink-0 font-semibold text-primary underline underline-offset-2"
              onClick={async () => {
                toast.dismiss(t.id);
                try {
                  // 되돌림 표시 — 변경 이력에 '새 근무'가 아니라 되돌림으로 남는다(설계 D4-04). 시나리오 스냅샷에는 싣지 않는다.
                  await api.saveSchedule({ ...snapshot, undo: true });
                  toast.success("근무를 복구했습니다.");
                } catch (error) {
                  toast.error(scheduleErrorMessage(error, "복구하지 못했습니다. 다시 등록해주세요."));
                }
              }}
            >
              되돌리기
            </button>
          </span>
        ),
        { duration: 8000 },
      );
      onClose();
    } catch (error) {
      setErrors({ form: scheduleErrorMessage(error, "삭제 중 오류가 발생했습니다.") });
    }
  };

  return async () => {
    const target = editing;
    if (!target?.id || !user || isSaving) return;

    if (!canEditScheduling(user)) {
      setErrors({ form: "권한이 없습니다." });
      return;
    }

    const isAssigned = isAssignedToClient(user, target.clientId, clients);
    if (!isAssigned) {
      setErrors({ form: "담당하지 않는 대상자의 일정을 삭제할 수 없습니다." });
      return;
    }

    if (!confirm("이 근무를 삭제하시겠습니까?")) return;
    await runLocked(() => deleteWithUndo(target));
  };
}
