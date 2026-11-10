// src/domain/client/clientLimits.ts
// 대상자 서비스 한도 계산 헬퍼

import { getDayActivityExtendedDeductionHours } from "@/domain/client/dayActivityExtendedDeduction";
import type { Client } from "@/types";

/**
 * 주간활동 확장형 **이용 시간** — 대상자 설정에 입력한 값(미설정/무효값은 0). 표시용이다.
 * ⚠️ 차감 시간이 아니다. 활동지원에서 빼는 시간은 해마다 정해지는 값이다(`getDayActivityExtendedDeduction`, A2-002).
 */
export function getDayActivityExtendedHours(client: Client): number {
  const v = client.주간활동ExtendedHours;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * '주간활동 확장형'을 체크한 대상자인가. 편집 화면의 체크 상태와 같은 기준이다 — 체크를 끄면
 * 이 키를 지우고(clientEditorForm) 켜면 이용 시간을 저장하므로 **키가 있으면 체크**다.
 * 이용 시간 값(0 포함)은 차감 시간과 무관하다(업무 결정 2026-11-10).
 */
export function isDayActivityExtended(client: Client): boolean {
  const v = client.주간활동ExtendedHours;
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

/**
 * 확장형을 뺀 **복지부 월 배정** — 이월 계산의 월 배정이다(현황 ③·⑥, `computeActivityLimit`).
 *
 * 업무 결정(2026-11-10, A2-002): 확장형은 활동지원 **복지부** 배정에서 그 해의 차감 시간을 뺀다.
 * 이월은 이렇게 뺀 복지부 시간에서 활동지원을 쓰고 남은 만큼만 가능하다. 예전에는 한도(①)만 줄이고
 * 이월은 빼기 전 복지부로 계산해, 확장형 대상자의 이월이 매달 차감 시간만큼 부풀었다.
 * 복지부보다 차감이 크면 0에서 멈춘다 — 남는 차감을 서울시·지역구로 넘기지 않는다.
 *
 * @param welfareHours 복지부 월 배정(확장형 차감 전, `활동지원Voucher.복지부`)
 * @param year 그 달의 연도 — 차감 시간은 달마다 **그 달의 해** 값을 쓴다
 */
export function getWelfareAllocationAfterExtended(client: Client, welfareHours: number, year: number): number {
  if (!isDayActivityExtended(client)) return welfareHours;
  return Math.max(0, welfareHours - getDayActivityExtendedDeductionHours(year));
}

/**
 * 그 달 활동지원 월 한도에서 실제로 빼는 확장형 시간.
 *
 * 복지부에서만 빼므로 복지부 배정보다 클 수 없다(서울시·지역구 몫은 그대로 — 혼합 재원 대상자).
 * 재원 구분(`활동지원Voucher`)이 아예 없는 레거시 문서는 복지부 몫을 알 수 없어 종전처럼 활동지원 한도
 * 전체를 상한으로 본다 — 조용히 차감을 없애면 한도가 부푼다. 이 문서는 복지부 이월도 없다(복지부 미설정).
 * (편집 화면은 활동지원 한도를 늘 재원 합계로 저장하므로 새로 저장한 문서에는 재원 구분이 있다.)
 */
export function getDayActivityExtendedDeduction(client: Client, year: number): number {
  if (!isDayActivityExtended(client)) return 0;
  const voucher = client.활동지원Voucher;
  const cap = voucher === undefined
    ? (client.serviceLimits?.["활동지원"] ?? 0)
    : (voucher.복지부 ?? 0);
  return Math.min(getDayActivityExtendedDeductionHours(year), Math.max(0, cap));
}

/**
 * 활동지원 유효 월 한도 = serviceLimits["활동지원"] − 그 해의 확장형 차감(복지부 몫에서만).
 * 활동지원 한도가 미설정이면 undefined (차감할 대상 없음).
 */
export function getActivitySupportEffectiveLimit(client: Client, year: number): number | undefined {
  const base = client.serviceLimits?.["활동지원"];
  if (base === undefined) return undefined;
  return Math.max(0, base - getDayActivityExtendedDeduction(client, year));
}

/** 시니어 월 회차 한도 기본값 — 편집 화면에서 비워 둔 대상자에게 적용한다. */
const DEFAULT_SENIOR_SESSION_LIMIT = 20;

/**
 * 시니어 월 회차 한도. 정본은 편집 화면이 쓰는 `serviceLimits["시니어"]`(정수 회차)다.
 * ⚠️ 예전에는 현황 표·근무 창이 아무 화면도 쓰지 않는 `시니어SessionLimit`만 읽어 편집값이
 *    반영되지 않고 늘 20회였다(A2-004). 옛 필드는 마이그레이션 전까지 폴백으로만 읽는다.
 */
export function getSeniorSessionLimit(client: Client): number {
  return client.serviceLimits?.["시니어"] ?? client.시니어SessionLimit ?? DEFAULT_SENIOR_SESSION_LIMIT;
}

/** 명절 달 판정에 쓰는 공휴일 명칭 키워드 (설날·추석 및 대체공휴일 명칭 포함) */
const MYEONGJEOL_KEYWORDS = ["설날", "추석"] as const;

/**
 * 해당 월 공휴일 명칭 목록에 설날·추석이 하나라도 있으면 명절 달로 본다.
 * 정부 공휴일 API가 "설날", "추석", "설날 다음날" 등 명칭을 그대로 주므로
 * 부분 문자열 매칭으로 대체공휴일까지 포함해 판정한다.
 */
export function isMyeongjeolMonth(monthHolidayNames: string[]): boolean {
  return monthHolidayNames.some((name) =>
    MYEONGJEOL_KEYWORDS.some((keyword) => name.includes(keyword)),
  );
}

/**
 * 서울시 바우처 명절 추가 시간 (미설정/무효값은 0).
 * 관리자가 서울시 바우처 이용 대상자에게만 입력하는 값으로, 명절 달 한도에만
 * 더하며 다음 달로 이월되지 않는다(그 달에 소멸).
 */
export function getSeoulHolidayExtraHours(client: Client): number {
  const v = client.활동지원명절추가시간;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * 명절 달이면 서울시 명절 추가 시간을, 아니면 0을 반환한다.
 * 활동지원 유효 월 한도에 더하는 용도이며 이월 계산에는 포함하지 않는다.
 */
export function getActivitySupportHolidayBonus(
  client: Client,
  monthHolidayNames: string[],
): number {
  return isMyeongjeolMonth(monthHolidayNames) ? getSeoulHolidayExtraHours(client) : 0;
}
