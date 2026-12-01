// src/features/settings/hooks/useFirestoreUsage.ts
// "오늘 읽기량" 카드(관리 › 시스템 › 데이터 `/settings/data`)의 조회 상태.
//
// ⚠️ 창 포커스·탭 복귀마다 다시 부르지 않는다 — 그런 재요청이 읽기를 부풀린 주범이었다(docs/errors.md 2026-10-15).
// 진입할 때 1회, 그 뒤로는 사용자가 새로고침을 누를 때만 받는다.
// (이 조회는 Cloud Monitoring을 읽으므로 Firestore 비용은 인증용 users 문서 1건뿐이다.)
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchFirestoreUsageToday } from "@/services/firestore-usage.service";
import type { FirestoreUsageResponse } from "@/domain/shared/firestoreQuota";

interface FirestoreUsageState {
  usage: FirestoreUsageResponse | null;
  loading: boolean;
  failed: boolean;
  refresh: () => void;
}

export function useFirestoreUsage(enabled: boolean): FirestoreUsageState {
  const [usage, setUsage] = useState<FirestoreUsageResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const requestId = useRef(0);

  const load = useCallback(() => {
    const id = ++requestId.current;
    setLoading(true);
    fetchFirestoreUsageToday()
      .then((next) => {
        if (id !== requestId.current) return;
        setUsage(next);
        setFailed(false);
      })
      .catch(() => {
        if (id === requestId.current) setFailed(true);
      })
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (!enabled) return;
    load();
    return () => { requestId.current += 1; };
  }, [enabled, load]);

  return { usage, loading, failed, refresh: load };
}
