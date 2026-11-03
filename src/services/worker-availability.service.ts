// src/services/worker-availability.service.ts
// 지원인력 가용성 I/O — 월별 근무 불가와 상시 요일 가용성.
//
// 실시간 구독을 쓰지 않고 **요청 시 한 번만 읽는다**. 가용성은 근무표를 짤 때만 보는 값이라
// 달력처럼 상시 구독할 이유가 없고, 문서가 2건뿐이라 요청 1회에 읽기 2건으로 끝난다.

import type { MonthAvailability, UnavailableBlock, WeeklyWindows } from "@/types";
import { getRequiredIdToken } from "./api-client";

// ⚠️ 라우트 경로를 **문자열로 적는다.** `COLLECTIONS.WORKER_AVAILABILITY`로 만들면
// `/api/workerAvailability`가 되는데 실제 라우트는 `/api/worker-availability`라 전부 404다.
// 컬렉션 이름(camelCase)과 라우트 경로(kebab-case)는 서로 다른 이름 공간이고, 둘이 우연히
// 비슷해 보인다고 한쪽에서 다른 쪽을 만들면 안 된다 — 다른 서비스도 전부 경로를 직접 적는다.
const ENDPOINT = "/api/worker-availability";

export interface AvailabilitySnapshot {
  /** 인력별 상시 요일 가용성. 키가 없는 인력 = 미설정(제약 없음). */
  weeklyByWorker: Record<string, WeeklyWindows>;
  /** 요청한 달의 근무 불가. month를 주지 않으면 undefined. */
  month?: MonthAvailability;
}

async function request(method: string, body: unknown): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch(ENDPOINT, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "가용성을 저장하지 못했습니다.");
  }
}

/** 상시 가용성(+선택한 달의 근무 불가)을 읽는다. */
export async function fetchWorkerAvailability(monthKey?: string): Promise<AvailabilitySnapshot> {
  const token = await getRequiredIdToken();
  const query = monthKey ? `?month=${encodeURIComponent(monthKey)}` : "";
  const response = await fetch(`${ENDPOINT}${query}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "가용성을 불러오지 못했습니다.");
  }
  const data = await response.json();
  return {
    weeklyByWorker: data.weekly?.byWorker ?? {},
    ...(data.month && { month: data.month as MonthAvailability }),
  };
}

/** 한 인력의 그 달 근무 불가 목록을 통째로 교체한다. */
export async function saveMonthUnavailability(
  workerId: string,
  monthKey: string,
  blocks: UnavailableBlock[],
): Promise<void> {
  await request("PUT", { workerId, monthKey, blocks });
}

/**
 * 한 인력의 상시 요일 가용성을 통째로 교체한다.
 * ⚠️ `{}`는 "모든 요일 불가"다. 미설정으로 되돌리려면 `unsetWeeklyAvailability`를 쓴다.
 */
export async function saveWeeklyAvailability(
  workerId: string,
  weekly: WeeklyWindows,
): Promise<void> {
  await request("PUT", { workerId, weekly });
}

/**
 * 한 인력의 상시 요일 가용성을 **미설정(제약 없음)**으로 되돌린다 — 저장된 키를 지운다.
 * 화면이 미설정을 `{}`로 저장해 "언제든 가능"이 "모든 요일 불가"로 뒤집혔다(A6-003).
 */
export async function unsetWeeklyAvailability(workerId: string): Promise<void> {
  await request("PUT", { workerId, weekly: null });
}

/** 한 인력의 그 달 근무 불가를 모두 지운다(= 불가 없음). */
export async function clearMonthUnavailability(workerId: string, monthKey: string): Promise<void> {
  await request("DELETE", { workerId, monthKey });
}
