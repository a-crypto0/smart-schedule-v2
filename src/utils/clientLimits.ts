// src/utils/clientLimits.ts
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
