// src/types/settings.ts
// 서버만 쓰는 `settings/*` 문서 — 저장 모양 그대로(설계 D1-02). 다른 설정 문서는 쓰는 도메인 파일에 있다(`TeamConfig`·`HouseCoachConfig`).

import type { ISOTimestamp } from "./common";

/** `settings/staffLeaveEntitlements` — 직원 uid → 연차 부여일수(0~366). 연도 구분이 없고, 없는 직원은 화면이 15일로 본다. */
export interface StaffLeaveEntitlements {
  entitlements: Record<string, number>;
}

/** `settings/apiConfig` — 공휴일 API 키. 서버만 읽는다(rules가 관리자 브라우저도 막는다 — B5-027). */
export interface HolidayApiConfig {
  holidayApiKey: string;
}

/**
 * `settings/bootstrap` — 최초 관리자 생성 잠금(`POST /api/setup`).
 * `creating`이 10분 넘게 그대로면 낡은 잠금이라 다시 시작할 수 있다. 끝나면 `completed`와 만든 관리자 uid.
 */
export interface BootstrapState {
  status: "creating" | "completed";
  createdAt: ISOTimestamp;
  adminUid?: string;
}
