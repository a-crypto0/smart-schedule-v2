// src/services/worker-availability.service.ts
// 지원인력 가용성 I/O — 월별 근무 불가와 상시 요일 가용성.
//
// 실시간 구독을 쓰지 않고 **요청 시 한 번만 읽는다**. 가용성은 근무표를 짤 때만 보는 값이라
// 달력처럼 상시 구독할 이유가 없고, 문서가 2건뿐이라 요청 1회에 읽기 2건으로 끝난다.

import { COLLECTIONS } from "@/constants";
import type { MonthAvailability, UnavailableBlock, WeeklyWindows } from "@/types";
import { getRequiredIdToken } from "./api-client";

export interface AvailabilitySnapshot {
  /** 인력별 상시 요일 가용성. 키가 없는 인력 = 미설정(제약 없음). */
  weeklyByWorker: Record<string, WeeklyWindows>;
  /** 요청한 달의 근무 불가. month를 주지 않으면 undefined. */
  month?: MonthAvailability;
}

async function request(method: string, body: unknown): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch(`/api/${COLLECTIONS.WORKER_AVAILABILITY}`, {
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
  const response = await fetch(`/api/${COLLECTIONS.WORKER_AVAILABILITY}${query}`, {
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

/** 한 인력의 상시 요일 가용성을 통째로 교체한다. */
export async function saveWeeklyAvailability(
  workerId: string,
  weekly: WeeklyWindows,
): Promise<void> {
  await request("PUT", { workerId, weekly });
}

/**
 * 한 인력의 상시 요일 가용성을 **비운다**(= 모든 요일 불가).
 * ⚠️ "미설정(제약 없음)"으로 되돌리는 것이 아니다. 되돌리려면 화면에서 그렇게 안내해야 한다.
 */
export async function clearWeeklyAvailability(workerId: string): Promise<void> {
  await request("DELETE", { workerId });
}

/** 한 인력의 그 달 근무 불가를 모두 지운다(= 불가 없음). */
export async function clearMonthUnavailability(workerId: string, monthKey: string): Promise<void> {
  await request("DELETE", { workerId, monthKey });
}
