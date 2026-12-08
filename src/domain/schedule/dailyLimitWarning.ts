// src/domain/schedule/dailyLimitWarning.ts
// 소프트 일일 한도(활동지원 12h · 방문형 8h) 초과 판정 — 일괄 경로 공용.
//
// 왜 따로 뒀나: 일괄 경로 6곳(자동생성·패턴·일괄작성·바우처제안·CSV·지난달복사)이
// 전부 `if (limit !== undefined && isDailyLimitHard(service))`로 묶여 있어
// **소프트 한도는 검사 자체를 건너뛰었다.** 하드(시니어 3h)만 막고 나머지는 통과라
// 한 번에 수십 건을 만들면서 12시간 초과가 몇 건인지 아무도 알 수 없었다.
// 모달 단건 저장과 드래그는 이미 토스트로 경고하고 있었다 — 일괄 경로만 비어 있었다.
//
// 막지는 않는다. `bulkSchedulePlan.test.ts`가 "a warning, not a wall"로 고정하듯
// 소프트 한도는 사회복지사가 보고 판단할 값이지 차단 조건이 아니다.
import {
  findDailyLimitExcess,
  type DailyLimitExcess,
  type DailyLimitPeer,
  type DailyLimitScopeInput,
} from "@/domain/schedule/dailyLimit";

export interface SoftDailyLimitHit {
  date: string;
  service: string;
  /** 그 서비스의 하루 한도(h) */
  limitHours: number;
  /** 이 근무까지 더한 그날 합계(h) */
  totalHours: number;
}

/**
 * 소프트 한도를 넘는지 본다. 넘지 않거나 판정 대상이 아니면 `null`.
 *
 * - 하드 한도(시니어)는 호출 측이 이미 차단하므로 여기서는 **소프트만** 본다.
 * - 넘는지는 저장 판정과 같은 `findDailyLimitExcess`가 정한다 — 공백(미배정)은 건너뛰고,
 *   합산 축(방문형=근무자 / 기관형=대상자)은 `matchesDailyLimitScope`다.
 */
export function checkSoftDailyLimit(
  candidate: DailyLimitScopeInput,
  effectiveHours: number,
  peers: readonly DailyLimitPeer[],
  excludeId?: string,
): SoftDailyLimitHit | null {
  const others = excludeId ? peers.filter((peer) => peer.id !== excludeId) : peers;
  return softDailyLimitHitOf(candidate, findDailyLimitExcess(candidate, effectiveHours, others));
}

/**
 * 넘침 판정(`findDailyLimitExcess` — 저장 판정 `checkScheduleWrite`의 `dailyLimitExcess`도 같은 값)을 경고 한 건으로.
 * 넘지 않았거나 하드(시니어 — 저장 판정이 이미 막는다)면 null.
 */
export function softDailyLimitHitOf(
  candidate: Pick<DailyLimitScopeInput, "date" | "service">,
  excess: DailyLimitExcess | null,
): SoftDailyLimitHit | null {
  if (!excess || excess.hard) return null;
  return {
    date: candidate.date,
    service: candidate.service,
    limitHours: excess.limitHours,
    totalHours: excess.usedHours + excess.addedHours,
  };
}

/** "활동지원 12시간 초과 2건 · 방문요양 8시간 초과 1건" — 패널이 그대로 쓰는 요약. */
export function describeSoftDailyLimitHits(hits: SoftDailyLimitHit[]): string {
  if (hits.length === 0) return "";
  const byKey = new Map<string, { service: string; limitHours: number; count: number }>();
  for (const hit of hits) {
    const key = `${hit.service}|${hit.limitHours}`;
    const entry = byKey.get(key);
    if (entry) entry.count += 1;
    else byKey.set(key, { service: hit.service, limitHours: hit.limitHours, count: 1 });
  }
  return [...byKey.values()]
    .map((entry) => `${entry.service} ${entry.limitHours}시간 초과 ${entry.count}건`)
    .join(" · ");
}
