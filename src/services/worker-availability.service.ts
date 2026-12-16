// src/services/worker-availability.service.ts
// 지원인력 가용성 I/O — 월별 근무 불가와 상시 요일 가용성.
//
// 실시간 구독을 쓰지 않고 **요청 시 한 번만 읽는다**. 가용성은 근무표를 짤 때만 보는 값이라
// 달력처럼 상시 구독할 이유가 없고, 문서가 2건뿐이라 요청 1회에 읽기 2건으로 끝난다.

import type { MonthAvailability, MyAvailability, UnavailableBlock, WeeklyWindows } from "@/types";
import { apiJson, apiSend } from "./api-client";

// ⚠️ 라우트 경로를 **문자열로 적는다.** `COLLECTIONS.WORKER_AVAILABILITY`로 만들면
// `/api/workerAvailability`가 되는데 실제 라우트는 `/api/worker-availability`라 전부 404다.
// 컬렉션 이름(camelCase)과 라우트 경로(kebab-case)는 서로 다른 이름 공간이고, 둘이 우연히
// 비슷해 보인다고 한쪽에서 다른 쪽을 만들면 안 된다 — 다른 서비스도 전부 경로를 직접 적는다.
const ENDPOINT = "/api/worker-availability";

interface AvailabilitySnapshot {
  /** 인력별 상시 요일 가용성. 키가 없는 인력 = 미설정(제약 없음). */
  weeklyByWorker: Record<string, WeeklyWindows>;
  /** 요청한 달의 근무 불가. month를 주지 않으면 undefined. */
  month?: MonthAvailability;
}

/** 근무 창 알림의 탭 메모리 — `peekWorkerAvailability`. 키는 `uid|YYYY-MM`. */
const peekCache = new Map<string, { at: number; request: Promise<AvailabilitySnapshot> }>();

async function request(method: "PUT" | "DELETE", body: unknown): Promise<void> {
  try {
    await apiSend(ENDPOINT, { method, json: body, fallback: "가용성을 저장하지 못했습니다." });
  } finally {
    // 이 탭에서 고쳤으면 근무 창 알림이 옛 값을 보이지 않게 — 실패해도 일부가 저장됐을 수 있어 늘 비운다.
    peekCache.clear();
  }
}

/** 상시 가용성(+선택한 달의 근무 불가)을 읽는다. */
export async function fetchWorkerAvailability(monthKey?: string): Promise<AvailabilitySnapshot> {
  const query = monthKey ? `?month=${encodeURIComponent(monthKey)}` : "";
  const data = await apiJson<{ weekly?: { byWorker?: Record<string, WeeklyWindows> }; month?: MonthAvailability }>(
    `${ENDPOINT}${query}`,
    { fallback: "가용성을 불러오지 못했습니다." },
  );
  return {
    weeklyByWorker: data.weekly?.byWorker ?? {},
    ...(data.month && { month: data.month as MonthAvailability }),
  };
}

/**
 * 근무 창의 근무 불가 알림이 읽는 달의 탭 메모리 — 사람·달마다 10분(설계 D4-07 다음 작업). 근무 창을 열 때마다
 * GET(서버 읽기 3 — 사용자 문서·상시·그 달, 키가 있으면 인력 디렉터리 +1)을 다시 부르지 않게 한다. 실시간이 아니다 —
 * 다른 사람이 그 사이 적은 근무 불가는 10분 안에 보이지 않을 수 있다(알림일 뿐 저장 판정이 아니다).
 * 창 포커스·탭 복귀로는 다시 받지 않는다(docs/errors.md 2026-10-15).
 */
export const AVAILABILITY_PEEK_LINGER_MS = 10 * 60_000;

/** 같은 사람·같은 달의 요청은 하나로 묶는다. 실패는 남기지 않는다. */
export function peekWorkerAvailability(uid: string, monthKey: string): Promise<AvailabilitySnapshot> {
  const key = `${uid}|${monthKey}`;
  const cached = peekCache.get(key);
  if (cached && Date.now() - cached.at < AVAILABILITY_PEEK_LINGER_MS) return cached.request;
  const pending = fetchWorkerAvailability(monthKey);
  peekCache.set(key, { at: Date.now(), request: pending });
  pending.catch(() => {
    if (peekCache.get(key)?.request === pending) peekCache.delete(key);
  });
  return pending;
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

/**
 * 지원인력 본인의 그 달 근무 불가와 상시 시간 — 읽기 전용(설계 D8-08). 화면을 열 때·달을 넘길 때만 부른다(읽기 2 + 인증 1).
 */
export async function fetchMyAvailability(monthKey: string): Promise<MyAvailability> {
  return apiJson<MyAvailability>(`${ENDPOINT}/mine?month=${encodeURIComponent(monthKey)}`, {
    fallback: "내 근무 불가를 불러오지 못했습니다.",
  });
}
