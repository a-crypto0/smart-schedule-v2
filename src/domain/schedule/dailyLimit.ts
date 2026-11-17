// src/domain/schedule/dailyLimit.ts
// 일일 한도 합산 축 — 어떤 근무끼리 하루 한도를 함께 세는가(방문형은 근무자, 기관형은 대상자).
//
// 한도 시간과 하드 여부는 서비스 능력표(`domain/service/serviceRegistry`의 `getDailyLimitHours`·`isDailyLimitHard` —
// 시니어만 저장을 막고 나머지는 경고)가 정한다. 서버 저장(`/api/schedules`)·근무 창·끌기·지난달 복사·자동 생성·패턴·
// 바우처 채우기가 이 술어 하나로 합산 대상을 고르고, 일괄 경로의 소프트 한도 경고(`dailyLimitWarning.ts`)도 같다.
// `workCalculation.ts`에 있던 것을 나눴다(B1-004).
import { allowsConcurrentClients } from "@/domain/service/serviceRegistry";

/** 일일 한도 합산 대상 판정에 필요한 최소 필드 */
export interface DailyLimitScopeInput {
  date: string;
  service: string;
  workerId: string;
  clientId: string;
}

/**
 * `candidate`가 `target`의 일일 한도에 함께 합산되는 근무인지.
 *
 * 같은 날·같은 서비스가 기본 조건이고, 나머지 한 축이 서비스 성격에 따라 갈린다:
 * - 방문형: **근무자** 기준. 한 사람이 하루에 몇 시간까지 일하느냐의 문제다.
 * - 기관형(주간활동·데이케어): **대상자** 기준. 한 인력이 여러 이용자를 동시에 담당하므로
 *   근무자로 합산하면 남의 이용시간까지 더해져 8시간을 늘 넘긴다. 이 한도는 원래
 *   이용자 1명의 하루 이용시간 제한이다.
 *
 * ⚠️ 호출 측에서 자기 자신(수정 대상 id)은 미리 제외하고 넘긴다.
 */
export function matchesDailyLimitScope(
  target: DailyLimitScopeInput,
  candidate: DailyLimitScopeInput,
): boolean {
  if (candidate.date !== target.date) return false;
  if (candidate.service !== target.service) return false;
  return allowsConcurrentClients(target.service)
    ? candidate.clientId === target.clientId
    : candidate.workerId === target.workerId;
}
