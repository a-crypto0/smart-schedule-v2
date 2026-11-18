// src/domain/schedule/dailyLimit.ts
// 일일 한도 — 어떤 근무끼리 하루 한도를 함께 세는가(방문형은 근무자, 기관형은 대상자)와 넘는지 판정(`findDailyLimitExcess`).
//
// 한도 시간과 하드 여부는 서비스 능력표(`domain/service/serviceRegistry`의 `getDailyLimitHours`·`isDailyLimitHard` —
// 시니어만 저장을 막고 나머지는 경고)가 정한다. 서버 저장 판정(`checkScheduleWrite` — 근무 창·끌기·일괄 작성·수정도 같은 함수)·
// 지난달 복사·CSV·패턴·바우처 채우기·자동 생성이 `findDailyLimitExcess` 하나로 넘는지 보고, 일괄 경로의 소프트 한도 경고
// (`dailyLimitWarning.ts`)도 같은 함수 위에 있다. 예전에는 하드 한도 사전 검사가 곳곳에 복제돼 공백 예외·합산 축이 갈렸다(A5-003·A5-053).
// `workCalculation.ts`에 있던 것을 나눴다(B1-004).
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { allowsConcurrentClients, getDailyLimitHours, isDailyLimitHard } from "@/domain/service/serviceRegistry";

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

/** 한도 합산에 넣는 근무. `hours`가 없으면 0으로 센다(서버와 같다). */
export interface DailyLimitPeer extends DailyLimitScopeInput {
  id?: string;
  hours?: number;
}

/** 일일 한도를 넘는다는 판정 — 화면 문구("현재 N시간 + 신규 M시간")도 이 값으로 만든다. */
export interface DailyLimitExcess {
  limitHours: number;
  /** 같은 날·같은 합산 축의 다른 근무 합 */
  usedHours: number;
  /** 이 근무의 실근무 시간 */
  addedHours: number;
  /** 하드 한도(시니어) — 저장을 막는다. 아니면 경고만 한다 */
  hard: boolean;
}

/**
 * 이 근무(`addedHours`)를 더하면 그날 일일 한도를 넘는가 — 넘지 않거나, 한도가 없는 서비스거나, 공백(미배정)이면 null.
 *
 * - 공백은 인력이 정해지기 전 임시 칸이라 건너뛴다(기관 서비스여도 — 서버가 처음부터 그랬다).
 * - 합산 축은 `matchesDailyLimitScope`(방문형 근무자 / 기관형 대상자)다.
 * - 한도와 **같으면** 넘지 않는다(`>`).
 *
 * ⚠️ `peers`에서 자기 자신(수정 대상 id)은 호출부가 미리 뺀다.
 */
export function findDailyLimitExcess(
  candidate: DailyLimitScopeInput,
  addedHours: number,
  peers: readonly DailyLimitPeer[],
): DailyLimitExcess | null {
  const limitHours = getDailyLimitHours(candidate.service);
  if (limitHours === undefined || isVacantWorkerId(candidate.workerId)) return null;
  const usedHours = peers
    .filter((peer) => matchesDailyLimitScope(candidate, peer))
    .reduce((sum, peer) => sum + (peer.hours ?? 0), 0);
  if (usedHours + addedHours <= limitHours) return null;
  return { limitHours, usedHours, addedHours, hard: isDailyLimitHard(candidate.service) };
}
