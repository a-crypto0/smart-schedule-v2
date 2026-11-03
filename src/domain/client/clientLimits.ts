// src/domain/client/clientLimits.ts
// 대상자 서비스 한도 계산 헬퍼

import type { Client } from "@/types";

/** 주간활동 확장형 이용 시간 (미설정/무효값은 0) */
export function getDayActivityExtendedHours(client: Client): number {
  const v = client.주간활동ExtendedHours;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * 활동지원 유효 월 한도 = serviceLimits["활동지원"] − 주간활동 확장형 시간.
 * 확장형은 활동지원 바우처를 소진하므로 설정 시간만큼 자동 차감한다.
 * 활동지원 한도가 미설정이면 undefined (차감할 대상 없음).
 */
export function getActivitySupportEffectiveLimit(client: Client): number | undefined {
  const base = client.serviceLimits?.["활동지원"];
  if (base === undefined) return undefined;
  return Math.max(0, base - getDayActivityExtendedHours(client));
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
