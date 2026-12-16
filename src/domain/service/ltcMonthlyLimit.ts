// src/domain/service/ltcMonthlyLimit.ts
// 장기요양(재가급여) 월 한도액의 정본 — 단가표의 등급별 한도액 행 + 대상자의 데이케어 가산(사용자 결정 2026-12-16).
//
// 한도액은 해마다 등급별로 정해져 단가표(`unitPrices`)에 같은 해 단가와 함께 둔다 — 근무표 현황·홈·일괄 패널이 이미 그 해
// 단가표를 읽고 있어 한도 때문에 더 읽지 않는다. 행 모양은 단가 행과 같고 서비스 자리에 `LTC_MONTHLY_LIMIT_SERVICE`,
// 구간은 0·0(구간 없음), 금액 자리(`basePrice`)에 한도액(원)을 둔다. 방문 단가 조회(`lookupUnitPrice`)는 방문 서비스만
// 보므로 이 행을 단가로 잡지 않는다.
//
// 데이케어를 월 15회 이상·하루 8시간 이상 이용하는 대상자는 한도액에 가산한다 — 1~2등급 10%, 3~5등급 20%.
// 인지지원등급은 가산이 없다. 이용 횟수·시간은 앱이 세지 않고 담당자가 대상자 설정에서 체크한다.
import { LTC_CLIENT_GRADES } from "@/domain/service/voucherPricing";
import type { Client, UnitPrice } from "@/types";

/** 단가표에서 등급별 재가급여 월 한도액 행의 서비스 자리 값. */
export const LTC_MONTHLY_LIMIT_SERVICE = "재가급여 월 한도액";

/** 데이케어 가산율 — 등급 → 비율. 없는 등급(인지지원등급)은 가산 없음. */
export const LTC_DAYCARE_BONUS_RATE_BY_GRADE: Readonly<Record<string, number>> = {
  "1등급": 0.1,
  "2등급": 0.1,
  "3등급": 0.2,
  "4등급": 0.2,
  "5등급": 0.2,
};

export function isLtcMonthlyLimitRow(price: Pick<UnitPrice, "service">): boolean {
  return price.service === LTC_MONTHLY_LIMIT_SERVICE;
}

/** 단가표(그 해)에서 등급의 월 한도액(원). 행이 없으면 undefined — 첫 행이 이긴다(단가 행과 같은 규칙). */
export function ltcGradeMonthlyLimit(grade: string | undefined, unitPrices: readonly UnitPrice[]): number | undefined {
  if (!grade) return undefined;
  return unitPrices.find((price) => isLtcMonthlyLimitRow(price) && price.grade === grade)?.basePrice;
}

/** 데이케어 가산이 있는 등급인가 — 대상자 편집이 이 등급에서만 체크 칸을 연다. */
export function gradeHasDaycareBonus(grade: string | undefined): boolean {
  return grade !== undefined && Object.hasOwn(LTC_DAYCARE_BONUS_RATE_BY_GRADE, grade);
}

/** 대상자 등급에 붙는 데이케어 가산율 — 체크하지 않았거나 가산이 없는 등급이면 0. */
export function ltcDaycareBonusRate(client: Pick<Client, "longTermCareGrade" | "longTermCareDaycareBonus">): number {
  if (client.longTermCareDaycareBonus !== true || !gradeHasDaycareBonus(client.longTermCareGrade)) return 0;
  return LTC_DAYCARE_BONUS_RATE_BY_GRADE[client.longTermCareGrade as string];
}

export interface LtcMonthlyLimitParts {
  /** 등급 한도액(원) */
  base: number;
  /** 데이케어 가산율(0·0.1·0.2) */
  bonusRate: number;
  /** 가산 금액(원) */
  bonus: number;
  /** 월 한도액 = 등급 한도액 + 가산(원) */
  total: number;
}

/**
 * 대상자의 그 해 월 한도액. 등급이 없거나 단가표에 그 등급의 한도액 행이 없으면 undefined — 금액 한도 없이 보인다.
 * 가산 금액은 원 단위로 반올림한다.
 */
export function ltcMonthlyLimitParts(
  client: Pick<Client, "longTermCareGrade" | "longTermCareDaycareBonus">,
  unitPrices: readonly UnitPrice[],
): LtcMonthlyLimitParts | undefined {
  const base = ltcGradeMonthlyLimit(client.longTermCareGrade, unitPrices);
  if (base === undefined) return undefined;
  const bonusRate = ltcDaycareBonusRate(client);
  const bonus = Math.round(base * bonusRate);
  return { base, bonusRate, bonus, total: base + bonus };
}

/** 대상자의 그 해 월 한도액(원) — `ltcMonthlyLimitParts`의 합계. */
export function ltcMonthlyLimitOf(
  client: Pick<Client, "longTermCareGrade" | "longTermCareDaycareBonus">,
  unitPrices: readonly UnitPrice[],
): number | undefined {
  return ltcMonthlyLimitParts(client, unitPrices)?.total;
}

/** 한도액 행을 넣을 수 있는 등급 — 대상자 등급 전부('공통'은 없다). */
export const LTC_MONTHLY_LIMIT_GRADES = LTC_CLIENT_GRADES;

/** 단가표 화면의 한도액 칸 초기값 — 등급 → 글자(행이 없으면 빈 칸). */
export function ltcMonthlyLimitInputs(unitPrices: readonly UnitPrice[]): Record<string, string> {
  return Object.fromEntries(
    LTC_MONTHLY_LIMIT_GRADES.map((grade) => {
      const amount = ltcGradeMonthlyLimit(grade, unitPrices);
      return [grade, amount === undefined ? "" : String(amount)];
    }),
  );
}

type MonthlyLimitWrite = Omit<UnitPrice, "id" | "createdAt" | "updatedAt"> & { id?: string };

export type LtcMonthlyLimitSavePlan =
  | { error: string }
  | { saves: MonthlyLimitWrite[]; deletes: string[] };

/**
 * 한도액 칸(등급 → 글자) → 단가표 쓰기. 빈 칸은 그 등급의 행을 지운다(빈 칸 = 삭제). 같은 해·같은 등급 행이 둘 이상이면
 * (전년도 복사를 두 번 누른 경우 등) 첫 행을 고치고 나머지는 지운다 — 화면은 첫 행만 보이기 때문이다. 바뀐 것이 없으면 둘 다 빈 목록.
 */
export function planLtcMonthlyLimitSave(
  year: number,
  unitPrices: readonly UnitPrice[],
  inputs: Readonly<Record<string, string>>,
): LtcMonthlyLimitSavePlan {
  const saves: MonthlyLimitWrite[] = [];
  const deletes: string[] = [];
  for (const grade of LTC_MONTHLY_LIMIT_GRADES) {
    const rows = unitPrices.filter((price) => isLtcMonthlyLimitRow(price) && price.grade === grade);
    const [first, ...duplicates] = rows;
    deletes.push(...duplicates.map((row) => row.id));
    const text = (inputs[grade] ?? "").trim().replace(/,/g, "");
    if (text === "") {
      if (first) deletes.push(first.id);
      continue;
    }
    const amount = Number(text);
    if (!Number.isInteger(amount) || amount <= 0) return { error: `${grade} 월 한도액을 원 단위 숫자로 입력하세요.` };
    if (first?.basePrice === amount) continue;
    saves.push({
      ...(first && { id: first.id }),
      year, service: LTC_MONTHLY_LIMIT_SERVICE, grade, minMinutes: 0, maxMinutes: 0, basePrice: amount,
    });
  }
  return { saves, deletes };
}
