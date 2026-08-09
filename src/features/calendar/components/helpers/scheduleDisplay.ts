// src/features/calendar/components/helpers/scheduleDisplay.ts
// 일정 카드의 이름 표시 모드 — 보는 사람의 문맥에 따라 대상자/지원인력을 선택한다.

import type { Schedule } from "@/types";

export type ScheduleNameMode = "worker" | "client" | "both";

/**
 * - 지원인력 본인 화면: 본인 이름 반복은 무의미 → 대상자명 표시
 * - 대상자 1명 선택: 대상자가 문맥상 자명 → 지원인력명 표시
 * - 복수/전체 대상자: 대상자명(주) + 지원인력명(부) 동시 표시
 */
export function getScheduleNameMode(
  isWorkerOnly: boolean,
  selectedClientCount: number,
): ScheduleNameMode {
  if (isWorkerOnly) return "client";
  return selectedClientCount === 1 ? "worker" : "both";
}

export function getScheduleDisplayName(
  schedule: Pick<Schedule, "clientName" | "workerName">,
  mode: ScheduleNameMode,
): { primary: string; secondary?: string } {
  if (mode === "client") return { primary: schedule.clientName };
  if (mode === "both") return { primary: schedule.clientName, secondary: schedule.workerName };
  return { primary: schedule.workerName };
}
