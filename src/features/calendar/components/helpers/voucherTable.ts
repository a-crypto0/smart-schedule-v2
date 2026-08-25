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
import { SERVICE_COLORS, LTC_RATE_SERVICES } from "@/constants";

const LTC_KEYS = LTC_RATE_SERVICES as readonly string[];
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

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * 바우처 행의 지원인력 하위 행.
 * workerBreakdown은 실근무+가산 합계라 가산을 빼서 실근무를 만든다(chip과 같은 규칙).
 * 사용 내림차순 — 표에서 많이 쓴 인력이 위로 온다.
 */
function buildSubRows(row: ServiceRow): VoucherTableSubRow[] {
  return Object.entries(row.workerBreakdown)
    .map(([name, used]) => {
      const bonus = row.workerBonusBreakdown[name] ?? 0;
      return { key: name, label: name, baseUsed: round2(used - bonus), bonus: round2(bonus), used: round2(used) };
    })
    .sort((a, b) => b.used - a.used || a.label.localeCompare(b.label, "ko"));
}

/**
 * 대상자 카드 하나의 표 행 — 도메인이 정렬한 순서(사용 내림차순)를 그대로 따른다.
 *
 * 시니어는 시간이 아니라 회차로 관리하므로 단위가 "회"이고, 회차와 가산 시간을 같은 열에
 * 섞을 수 없어 가산을 0으로 둔다(종전 표와 동일). 하위 행은 인력별 시간이라 그대로 둔다.
 * 요양급여(방문요양·데이케어·방문목욕)는 시간 배정이 없어 라벨에 방문 횟수를 붙인다 —
 * 금액 한도는 표 밖 "요양급여 합산"에서 본다.
 */
export function buildVoucherTableRows(services: ServiceRow[]): VoucherTableRow[] {
  return services.map((row) => {
    const isSenior = row.service === "시니어";
    const bonus = isSenior ? 0 : row.bonusHours;
    const isLtc = LTC_KEYS.includes(row.service);
    return {
      key: row.service,
      label: isLtc && row.visitCount > 0 ? `${row.service} · ${row.visitCount}회` : row.service,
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
