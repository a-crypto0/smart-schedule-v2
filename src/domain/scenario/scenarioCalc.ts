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
      },
      holidaySet,
    );
    const bonusMinutes = isTypeABonusService(it.service)
      ? (allocated.get(it.id) ?? 0)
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
