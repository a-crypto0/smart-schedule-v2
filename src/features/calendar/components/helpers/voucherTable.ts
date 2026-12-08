// src/features/calendar/components/helpers/voucherTable.ts
// 현황 패널 바우처 표의 행 만들기 — 도메인 값(ServiceRow)을 표 6열로 옮긴다.
//
// 열 정의(앱 전체 공통 어휘):
//   배정   = effectiveLimitHours (한도 + 이월 + 명절 추가)
//   실근무 = usedHours − bonusHours
//   가산   = bonusHours          (예전 표기 "추가")
//   사용   = usedHours           (= 실근무 + 가산)
//   잔여   = 배정 − 사용
//
// 지원인력은 별도 chip이 아니라 바우처 행의 **하위 행**으로 들어간다. 같은 계산식이므로
// 한 표에서 배분이 읽힌다. 인력 단위로는 배정·잔여가 없어 비운다.
import type { ServiceRow } from "@/domain/client/clientMonthSummary";
import { SERVICE_COLORS } from "@/constants";
import { round2 } from "@/domain/shared/rounding";

const FALLBACK_COLOR = "#6B7280";

/** 표 하위 행 — 지원인력 1명의 실근무·가산·사용 */
export interface VoucherTableSubRow {
  key: string;
  label: string;
  baseUsed: number;
  bonus: number;
  used: number;
}

export interface VoucherTableRow {
  key: string;
  label: string;
  color?: string;
  /** 배정(유효 한도). 자부담처럼 배정이 없으면 undefined */
  assigned?: number;
  /** 실근무(가산 제외) */
  baseUsed: number;
  /** 가산 */
  bonus: number;
  /** 사용(실근무 + 가산) */
  used: number;
  /** 잔여 = 배정 − 사용. 배정이 없으면 undefined */
  remaining?: number;
  /** 기본 "h", 시니어는 "회" */
  unit?: string;
  /** 지원인력별 하위 행 */
  children: VoucherTableSubRow[];
}

/**
 * 바우처 행의 지원인력 하위 행 — 인력 id마다 한 줄(동명이인은 두 줄, 개명해도 한 줄 — E15).
 * workerBreakdown은 실근무+가산 합계라 가산을 빼서 실근무를 만든다(chip과 같은 규칙).
 * 사용 내림차순 — 표에서 많이 쓴 인력이 위로 온다.
 */
function buildSubRows(row: ServiceRow): VoucherTableSubRow[] {
  return Object.entries(row.workerBreakdown)
    .map(([workerId, used]) => {
      const bonus = row.workerBonusBreakdown[workerId] ?? 0;
      const label = row.workerNames[workerId] ?? "이름 없음";
      return { key: workerId, label, baseUsed: round2(used - bonus), bonus: round2(bonus), used: round2(used) };
    })
    .sort((a, b) => b.used - a.used || a.label.localeCompare(b.label, "ko"));
}

/**
 * 대상자 카드 하나의 표 행 — 도메인이 정렬한 순서(사용 내림차순)를 그대로 따른다.
 *
 * 시니어는 시간이 아니라 회차로 관리하므로 단위가 "회"이고, 회차와 가산 시간을 같은 열에
 * 섞을 수 없어 가산을 0으로 둔다(종전 표와 동일). 하위 행은 인력별 시간이라 그대로 둔다.
 *
 * 요양급여 방문 횟수는 **라벨에 붙이지 않는다** — 좁은 도킹 패널에서 서비스명이 잘려
 * ("방문요양 · …") 정작 중요한 이름을 못 읽게 만들었다. 건수는 아래 "근무자별 실적"에서 본다.
 */
export function buildVoucherTableRows(services: ServiceRow[]): VoucherTableRow[] {
  return services.map((row) => {
    const isSenior = row.service === "시니어";
    const bonus = isSenior ? 0 : row.bonusHours;
    return {
      key: row.service,
      label: row.service,
      color: SERVICE_COLORS[row.service] ?? FALLBACK_COLOR,
      assigned: row.effectiveLimitHours,
      baseUsed: round2(row.usedHours - bonus),
      bonus: round2(bonus),
      used: round2(row.usedHours),
      remaining: row.effectiveLimitHours !== undefined
        ? round2(row.effectiveLimitHours - row.usedHours)
        : undefined,
      unit: isSenior ? "회" : "h",
      children: buildSubRows(row),
    };
  });
}
