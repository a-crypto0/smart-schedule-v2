// src/domain/coach/houseCoachWriteCost.ts
// 주거코치 근무 저장·삭제 한 요청(= 한 트랜잭션)의 커밋 전 쓰기 수와 주 락 범위.
// 서버(`src/server/routes/house-coach-shifts.ts`)가 이 수로 커밋 전에 409 `schedule-batch-writes-exceeded`를 내고(E9 — 설계 D2-04),
// 근무표 가져오기가 같은 수로 묶음을 나눈다(`splitHouseCoachSaves`) — 두 쪽이 다른 식을 쓰면 가져오기가 서버에서 막힌다.
// 쓰기 = 근무·변경 이력 2/건(저장·삭제) + 날짜 락 + (코치·주) 락 + 조직 월 게이트. 락은 읽은 뒤 지우므로 1건이 쓰기 1이다.
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import { occupiedDates, weekKey } from "@/domain/shared/dateHelpers";
import { MAX_SCHEDULE_TRANSACTION_WRITES } from "@/domain/schedule/scheduleMutation";
import { dayTypeOf } from "@/domain/coach/houseCoachValidation";
import type { HouseCoachShift } from "@/types";

type ShiftDates = Pick<HouseCoachShift, "date" | "isOvernightEnd">;
type ShiftWeekSource = Pick<HouseCoachShift, "coachId" | "date" | "dayType">;

/**
 * 주 52시간을 다시 재야 하는 (코치·주) — 저장할 **근무**(하루 유형 work)의 코치와 시작일의 주(월요일 키 `weekKey`, 주 합계와 같은 귀속).
 * 같은 코치·같은 주의 다른 날을 동시에 저장하면 날짜 락이 달라 서로의 새 근무를 보지 못하고 둘 다 52시간 검사를 통과한다(E39 ⑤) —
 * 서버가 이 쌍마다 락을 잡는다. 마커(주휴·연차·교육·회의)와 삭제·수정 전 근무는 주 합계를 늘리지 않아 잠그지 않는다.
 * 반환은 `{월요일}-{coachId}` 키(중복 없음, 처음 나온 순서).
 */
export function coachWeeksToLock(saves: readonly ShiftWeekSource[]): string[] {
  const keys = new Set<string>();
  for (const shift of saves) {
    if (dayTypeOf(shift) === "work") keys.add(`${weekKey(shift.date)}-${shift.coachId}`);
  }
  return [...keys];
}

/**
 * 주거코치 근무 POST·DELETE 한 요청의 커밋 전 쓰기 수.
 * `saves` = 저장할 항목, `previous` = 수정 전 문서(날짜 락·월 게이트만 보탠다), `deleted` = 함께(또는 DELETE로) 지울 근무.
 */
export function houseCoachSaveWriteCount({ saves, previous = [], deleted = [] }: {
  saves: ReadonlyArray<ShiftDates & ShiftWeekSource>;
  previous?: readonly ShiftDates[];
  deleted?: readonly ShiftDates[];
}): number {
  const touched = [...saves, ...previous, ...deleted];
  const dates = new Set(touched.flatMap((shift) => occupiedDates(shift)));
  const months = new Set(touched.map((shift) => shift.date.slice(0, 7)));
  return 2 * (saves.length + deleted.length) + dates.size + coachWeeksToLock(saves).length + months.size;
}

/**
 * 새 근무 목록을 한 요청 상한(항목 `MAX_WRITE_BATCH_ITEMS`·쓰기 `MAX_SCHEDULE_TRANSACTION_WRITES`) 안의 묶음으로 나눈다 — 받은 순서 그대로,
 * 넣으면 상한을 넘는 항목에서 새 묶음을 연다. 근무표 가져오기 전용이다: 연차 자동배치는 삭제와 저장이 한 트랜잭션이어야 해 나누지 않는다.
 */
export function splitHouseCoachSaves<T extends ShiftDates & ShiftWeekSource>(items: readonly T[]): T[][] {
  const chunks: T[][] = [];
  let current: T[] = [];
  for (const item of items) {
    const next = [...current, item];
    if (current.length > 0
      && (next.length > MAX_WRITE_BATCH_ITEMS || houseCoachSaveWriteCount({ saves: next }) > MAX_SCHEDULE_TRANSACTION_WRITES)) {
      chunks.push(current);
      current = [item];
    } else {
      current = next;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}
