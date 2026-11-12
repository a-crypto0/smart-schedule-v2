// src/domain/scenario/scenarioCalc.ts
// 시나리오 스냅샷의 hours·bonusHours를 서버(/api/schedules)와 동일한 규칙으로 재산출한다.
// 서버 트랜잭션을 타지 않는 시나리오 편집이 실제 근무표와 같은 계산 결과를 갖도록,
// calcWork(실근무)와 allocateTypeADayBonusMinutes(활동지원·자부담 가산 일 4h 캡 형제 배분)를
// 그대로 재사용한다(달력 미리보기·현황·비교가 저장값과 일치).
import {
  allocateTypeADayBonusMinutes,
  calcWork,
  isTypeABonusService,
} from "@/domain/schedule/workCalculation";
import type { ScenarioSchedule } from "@/types";

/**
 * 스냅샷 전체의 hours(실근무)와 bonusHours(가산)를 재계산한다.
 * - 실근무: 각 근무의 calcWork.effectiveHours (형제 무관, 휴게 공제 후).
 * - 가산: TYPE_A(활동지원·자부담)는 근무자·날짜 그룹 4h 캡 배분 결과, 그 외는 calcWork.bonusMinutes.
 * bonusHours가 0이면 키를 제거해 실제 근무 문서(0이면 미저장)와 형태를 맞춘다.
 */
export function recomputeScenarioSnapshot(
  items: ScenarioSchedule[],
  holidaySet: Set<string>,
): ScenarioSchedule[] {
  const allocated = allocateTypeADayBonusMinutes(
    items.map((it) => ({
      id: it.id,
      workerId: it.workerId,
      date: it.date,
      startTime: it.startTime,
      endTime: it.endTime,
      isOvernightEnd: it.isOvernightEnd ?? false,
      service: it.service,
      splitBonusAtMidnight: it.splitBonusAtMidnight ?? false,
    })),
    holidaySet,
  );

  return items.map((it) => {
    const calc = calcWork(
      {
        date: it.date,
        startTime: it.startTime,
        endTime: it.endTime,
        service: it.service,
        isOvernightEnd: it.isOvernightEnd ?? false,
        splitBonusAtMidnight: it.splitBonusAtMidnight ?? false,
        // 휴게시간 추가 — 저장 경로와 같은 실근무·야간·가산이 나오도록 그대로 넘긴다.
        breakStart: it.breakStart,
        breakEnd: it.breakEnd,
      },
      holidaySet,
    );
    // 배분에 없는 근무는 **자체 가산**으로 돌아간다(0이 아니다). 공백(미배정)이 그 경우다 —
    // 캡 그룹은 근무자별이라 공백을 넣으면 대상자가 달라도 한 덩어리가 되므로 제외하는데,
    // 0으로 폴백하면 미리보기에서 가산이 통째로 사라진다. 서버 저장 경로와 자부담 명세서는
    // 둘 다 calcWork의 자체 가산을 그대로 둔다.
    // ⚠️ 실제 근무자가 캡을 다 써서 0을 받은 경우는 Map에 0이 들어 있으므로 폴백하지 않는다.
    const bonusMinutes = isTypeABonusService(it.service)
      ? (allocated.get(it.id) ?? calc.bonusMinutes)
      : calc.bonusMinutes;
    const bonusHours = bonusMinutes / 60;
    const base: ScenarioSchedule = { ...it, hours: calc.effectiveHours };
    if (bonusHours > 0) return { ...base, bonusHours };
    // 0이면 키 제거(실제 문서와 동일 형태)
    const { bonusHours: _drop, ...rest } = base;
    void _drop;
    return rest as ScenarioSchedule;
  });
}
