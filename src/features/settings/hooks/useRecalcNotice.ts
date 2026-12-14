// src/features/settings/hooks/useRecalcNotice.ts
// 공휴일·자정 분할을 바꾼 화면의 '영향 받는 근무' 알림 상태(설계 E32 — D6-03). 누를 때만 미리 보기(읽기만)를 부르고, 건수를 보인 뒤
// 실행한다 — 관리 › 데이터 '근무 다시 계산'과 같은 API·같은 계획이다. 고칠 대상(`input`)이 바뀌면 받아 둔 결과를 버린다.
import { useState } from "react";
import toast from "react-hot-toast";
import { MAX_RECALC_SCHEDULE_READS } from "@/domain/schedule/scheduleRecalcPlan";
import type { ScheduleRecalcInput, ScheduleRecalcPreview, ScheduleRecalcResult } from "@/domain/schedule/scheduleRecalcApi";
import { recalcErrorMessage } from "@/features/settings/hooks/useScheduleRecalc";
import { applyScheduleRecalc, previewScheduleRecalc } from "@/services/scheduleRecalc.service";

interface NoticeState {
  /** 이 결과를 받은 대상 — 지금 대상과 다르면 버린다(받는 사이에 날짜가 늘었을 수 있다) */
  key: string;
  preview: ScheduleRecalcPreview | null;
  result: ScheduleRecalcResult | null;
}

const EMPTY: NoticeState = { key: "", preview: null, result: null };

/** 이 알림에서 날짜를 나눌 수는 없으므로 많으면 관리 › 데이터로 보낸다. */
function noticeErrorMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : "";
  if (code === "invalid-recalc-too-many") {
    return `영향 받는 근무가 ${MAX_RECALC_SCHEDULE_READS.toLocaleString("ko-KR")}건을 넘습니다. 관리 › 데이터 '근무 다시 계산'에서 날짜를 나눠 하세요.`;
  }
  return recalcErrorMessage(code);
}

export function useRecalcNotice(input: ScheduleRecalcInput | null) {
  const key = input ? JSON.stringify(input) : "";
  const [state, setState] = useState<NoticeState>(EMPTY);
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);
  const current = state.key === key ? state : EMPTY;

  const runPreview = async () => {
    if (!input || busy !== null) return;
    setBusy("preview");
    try {
      setState({ key, preview: await previewScheduleRecalc(input), result: null });
    } catch (error) {
      toast.error(noticeErrorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const runApply = async () => {
    const changeCount = current.preview?.changeCount ?? 0;
    if (!input || changeCount === 0 || busy !== null) return;
    if (!confirm(`근무 ${changeCount}건의 가산·실근무 시간을 지금 규칙으로 고칩니다. 계속할까요?`)) return;
    setBusy("apply");
    try {
      const result = await applyScheduleRecalc(input);
      setState({ key, preview: null, result });
      toast.success(`근무 ${result.updatedCount}건을 다시 계산했습니다.`);
    } catch (error) {
      setState(EMPTY);
      toast.error(`${noticeErrorMessage(error)} 일부는 고쳐졌을 수 있습니다 — 다시 세어 남은 근무를 확인하세요.`);
    } finally {
      setBusy(null);
    }
  };

  return { preview: current.preview, result: current.result, busy, runPreview, runApply };
}
