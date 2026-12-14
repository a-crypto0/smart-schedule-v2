// src/services/firestore-usage.service.ts
// "오늘 읽기량"·"읽기 나눠 보기" 카드(관리 › 시스템 › 데이터 `/settings/data`) — 서버가 Cloud Monitoring에서 받은 오늘의 Firestore 사용량과
// 읽기 계측(설계 D7-03)의 오늘 몫. 일괄 패널의 하루 총량(설계 D7-05)도 여기서 받는다.
import type { ReadMeterResponse } from "@/domain/admin/readMeter";
import type { FirestoreUsageResponse, TodayReadsResponse } from "@/domain/shared/firestoreQuota";
import { apiJson } from "./api-client";

export async function fetchFirestoreUsageToday(): Promise<FirestoreUsageResponse> {
  return apiJson<FirestoreUsageResponse>("/api/admin/read-usage", {
    cache: "no-store",
    statusError: (status) => `read-usage-${status}`,
  });
}

/** 오늘(태평양 날짜) 계측 — 누를 때만 부른다(계측 문서 1건 + 인증). */
export async function fetchReadMeterToday(): Promise<ReadMeterResponse> {
  return apiJson<ReadMeterResponse>("/api/admin/read-meter", {
    cache: "no-store",
    statusError: (status) => `read-meter-${status}`,
  });
}

/** 서버 인스턴스 캐시와 같은 1분 — 패널을 닫았다 다시 열어도 그 사이에는 요청하지 않는다. */
const TODAY_READS_TTL_MS = 60_000;
let todayReads: { at: number; value: Promise<TodayReadsResponse> } | null = null;

/** 오늘 쓴 읽기 수(관리자·사회복지사) — 일괄 패널이 보낼 근무가 생길 때 부른다(인증 2 + Monitoring). 실패는 기억하지 않는다. */
export function fetchTodayReads(now = Date.now()): Promise<TodayReadsResponse> {
  if (todayReads && now - todayReads.at < TODAY_READS_TTL_MS) return todayReads.value;
  const value = apiJson<TodayReadsResponse>("/api/read-usage", {
    cache: "no-store",
    statusError: (status) => `read-usage-${status}`,
  });
  todayReads = { at: now, value };
  value.catch(() => { if (todayReads?.value === value) todayReads = null; });
  return value;
}

export function resetTodayReadsForTest(): void {
  todayReads = null;
}
