// src/services/firestore-usage.service.ts
// "오늘 읽기량"·"읽기 나눠 보기" 카드(관리 › 시스템 › 데이터 `/settings/data`) — 서버가 Cloud Monitoring에서 받은 오늘의 Firestore 사용량과
// 읽기 계측(설계 D7-03)의 오늘 몫.
import type { ReadMeterResponse } from "@/domain/admin/readMeter";
import type { FirestoreUsageResponse } from "@/domain/shared/firestoreQuota";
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
