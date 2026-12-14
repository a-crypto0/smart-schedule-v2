// src/services/scheduleRecalc.service.ts
// 관리 › 데이터 '근무 다시 계산'(`POST /api/admin/schedule-recalc` — 설계 E32 서버 몫, D10-07)과 공휴일·자정 분할 변경 뒤의 알림이 부른다.
// 미리 보기는 읽기만, 실행은 고친다.
import type {
  ScheduleRecalcInput,
  ScheduleRecalcPreview,
  ScheduleRecalcResult,
} from "@/domain/schedule/scheduleRecalcApi";
import { invalidateHistoricalScheduleCache } from "@/utils/scheduleHistoryCache";
import { apiJson } from "./api-client";

export async function previewScheduleRecalc(input: ScheduleRecalcInput): Promise<ScheduleRecalcPreview> {
  return apiJson<ScheduleRecalcPreview>("/api/admin/schedule-recalc", {
    method: "POST",
    json: { ...input, apply: false },
    fallback: "schedule-recalc-failed",
  });
}

/** 고친다. 바뀐 달의 이월 이력 캐시(이 탭)를 지운다 — 근무 저장과 같다(`schedule.service.ts`). */
export async function applyScheduleRecalc(input: ScheduleRecalcInput): Promise<ScheduleRecalcResult> {
  const result = await apiJson<ScheduleRecalcResult>("/api/admin/schedule-recalc", {
    method: "POST",
    json: { ...input, apply: true },
    fallback: "schedule-recalc-failed",
  });
  if (result.updatedCount > 0) invalidateHistoricalScheduleCache(result.months);
  return result;
}
