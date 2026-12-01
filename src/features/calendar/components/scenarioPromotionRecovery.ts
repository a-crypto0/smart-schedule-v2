// src/features/calendar/components/scenarioPromotionRecovery.ts
import { missingOriginalSchedules, toScheduleWriteInput } from "@/domain/scenario/scenarioPromote";
import type { Schedule, ScheduleWriteInput } from "@/types";

/** 반영 실패 시 조회 시점에 보이지 않는 원본의 복구를 시도한다. 원상복구 보장은 아니다. */
export async function restoreMissingOriginals(
  original: Schedule[],
  readCurrent: () => Promise<Schedule[]>,
  restore: (items: ScheduleWriteInput[]) => Promise<void>,
): Promise<number> {
  const current = await readCurrent();
  const missing = missingOriginalSchedules(original, current);
  if (missing.length > 0) await restore(missing.map(toScheduleWriteInput));
  return missing.length;
}
