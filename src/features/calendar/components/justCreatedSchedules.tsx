// src/features/calendar/components/justCreatedSchedules.tsx
// 실제 근무에 바로 쓰는 여러 건 만들기(지난달 복사·패턴 적용·CSV 가져오기·일괄 작성)의 머리 한 줄과 끝 안내(설계 D9-02).
// 끝 안내는 새로 만든 근무가 있으면 '방금 만든 N건 지우기' 단추를 붙인다 — 지우는 것은 서버가 저장했다고 알려 준 id뿐이다
// (`saveSchedulesBatch`의 반환값·진행 알림의 `createdIds` — 나눠 보내다 멈췄으면 저장된 청크의 것만). 단추는 이 안내에만 있다(실행 취소 스택에
// 넣지 않는다 — 수십·수백 건이라 한 번의 Ctrl+Z로 지우기엔 크다). 지우는 비용은 이달 삭제와 같은 식(150건씩 독립 요청).
// 바우처 조정 제안은 근무를 지운 뒤 저장해 이 단추로 되돌릴 수 없다 — 그 패널은 적용 전에 확인을 묻는다.
"use client";
import toast, { type Toast } from "react-hot-toast";
import { deleteSchedulesBatch } from "@/services/schedule.service";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";

export const DIRECT_SAVE_NOTICE = "실제 근무에 바로 저장합니다.";
const UNDO_HINT = " 새로 만든 근무는 끝 안내의 '방금 만든 N건 지우기'로 지울 수 있습니다.";

/** 바로 쓰는 패널의 머리 한 줄 — `creates`면 끝 안내의 지우기 단추도 알린다(일괄 수정은 만들지 않는다). */
export function DirectSaveNotice({ creates = true }: { creates?: boolean }) {
  return (
    <p role="note" className="rounded border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800">
      ⚠️ {DIRECT_SAVE_NOTICE}{creates && UNDO_HINT}
    </p>
  );
}

export const justCreatedDeleteLabel = (count: number) => `방금 만든 ${count}건 지우기`;

async function deleteJustCreated(ids: readonly string[], onDeleted?: () => void): Promise<void> {
  if (!window.confirm(`방금 만든 근무 ${ids.length}건을 지웁니다. 다른 근무는 그대로입니다.`)) return;
  let done = 0;
  try {
    await deleteSchedulesBatch([...ids], (count) => { done = count; });
    done = ids.length;
    toast.success(`방금 만든 근무 ${ids.length}건을 지웠습니다.`);
  } catch (error) {
    const reason = apiErrorText(error, "알 수 없는 오류");
    toast.error(done > 0
      ? `${ids.length}건 중 ${done}건은 지웠고 나머지는 지우지 못했습니다: ${reason}. 근무표를 확인해 주세요.`
      : `지우지 못했습니다: ${reason}. 근무표를 확인해 주세요.`, { duration: 10_000 });
  } finally {
    if (done > 0) onDeleted?.();
  }
}

/**
 * 여러 건 만들기의 끝 안내. `createdIds`가 비면 문구만(성공은 기본 길이, 실패는 10초), 있으면 10초 동안 지우기 단추를 붙인다.
 * `onDeleted` — 하나라도 지웠을 때(패널이 열려 있으면 검증 조회를 다시 읽는다 — 지운 근무를 '이미 있음'으로 건너뛰지 않게).
 */
export function announceCreated(
  message: string,
  createdIds: readonly string[],
  options: { failed?: boolean; onDeleted?: () => void } = {},
): void {
  const show = options.failed ? toast.error : toast.success;
  if (createdIds.length === 0) {
    if (options.failed) show(message, { duration: 10_000 }); else show(message);
    return;
  }
  const ids = [...createdIds];
  show((t: Toast) => (
    <span className="flex flex-col items-start gap-1">
      {message}
      <button
        type="button"
        className="font-semibold text-primary underline underline-offset-2"
        onClick={() => {
          toast.dismiss(t.id);
          void deleteJustCreated(ids, options.onDeleted);
        }}
      >
        {justCreatedDeleteLabel(ids.length)}
      </button>
    </span>
  ), { duration: 10_000 });
}
