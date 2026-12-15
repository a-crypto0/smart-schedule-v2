// src/domain/client/activitySupportFunds.ts
// 활동지원 재원 코드표(설계 D5-01 · D1-06 — `docs/설계-체계/06-코드표.md` '활동지원 재원'). 저장 키(`clients.activitySupportVoucher`의 키)는
// 영어 코드이고 화면 글자는 라벨이다 — 필드 이름은 영어, 화면은 한글(설계 D5-03).
// 재원별 규칙: 다음 달로 이월되는 것은 국비(복지부)뿐이다(`carriesOver` — 한도·이월의 국비 몫 `domain/client/activityLimit.ts`, 자동 생성 `domain/roster/autoRosterPlan.ts`).
// 명절 추가 시간(`clients.activitySupportLunarHolidayExtraHours`)은 서울시 바우처의 것이고 이월하지 않는다.
import type { ActivitySupportVoucher } from "@/types";

type ActivitySupportFundRow = {
  /** 화면 글자 */
  label: string;
  /** 남은 시간이 다음 달로 넘어가는가 */
  carriesOver: boolean;
};

export const ACTIVITY_SUPPORT_FUND_TABLE = {
  national: { label: "복지부", carriesOver: true },
  metro: { label: "서울시", carriesOver: false },
  district: { label: "지역구", carriesOver: false },
} as const satisfies Record<keyof ActivitySupportVoucher, ActivitySupportFundRow>;

export type ActivitySupportFund = keyof typeof ACTIVITY_SUPPORT_FUND_TABLE;

/** 화면 순서(국비 → 시비 → 구비) — 입력 칸·상세 줄이 이 순서로 보인다. */
export const ACTIVITY_SUPPORT_FUNDS = Object.keys(ACTIVITY_SUPPORT_FUND_TABLE) as readonly ActivitySupportFund[];

export function isActivitySupportFund(value: unknown): value is ActivitySupportFund {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ACTIVITY_SUPPORT_FUND_TABLE, value);
}

export function activitySupportFundLabel(fund: ActivitySupportFund): string {
  return ACTIVITY_SUPPORT_FUND_TABLE[fund].label;
}

/** 재원 합계(시간) — 활동지원 월 한도는 이 값과 같아야 한다(서버 `client-activity-total-mismatch`). */
export function activitySupportVoucherTotal(voucher: ActivitySupportVoucher | undefined): number {
  if (!voucher) return 0;
  return ACTIVITY_SUPPORT_FUNDS.reduce((sum, fund) => sum + (voucher[fund] ?? 0), 0);
}
