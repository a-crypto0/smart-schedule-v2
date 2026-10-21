// src/services/firestore-usage.service.ts
// "오늘 읽기량" 카드(관리 › 시스템 › 데이터 `/settings/data`) — 서버가 Cloud Monitoring에서 받은 오늘의 Firestore 사용량.
import type { FirestoreUsageResponse } from "@/domain/shared/firestoreQuota";
import { getRequiredIdToken } from "./api-client";

export async function fetchFirestoreUsageToday(): Promise<FirestoreUsageResponse> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/admin/read-usage", {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`read-usage-${response.status}`);
  return (await response.json()) as FirestoreUsageResponse;
}
