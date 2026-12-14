// src/features/calendar/components/useChunkedSavePlan.ts
// 일괄 패널(지난달 복사·패턴 적용·CSV 가져오기)의 적용 전 안내 — 서비스(`saveSchedulesBatch`)와 같은 항목·같은 기존 근무로 보낼 순서
// (대상자별·날짜순)와 쓰기 상한(480)에 걸릴 묶음을 셈한다(`planChunkedSave`, B4-001 리뷰 반영). 패널은 돌려받은 `pool`을 저장에도 넘긴다 —
// 둘이 다른 근무로 셈하면 안내한 순서와 실제로 나가는 순서가 갈라진다.
// 같은 계획의 청크별 서버 읽기 합을 오늘 쓴 읽기와 견줘 하루 한도 안내(`quotaNotice`, 설계 D7-05)도 낸다 — 저장 뒤 달력 재요청은 넣지 않는다
// (그 대상자-월은 대개 write-through로 맞다).
import { useEffect, useMemo, useRef, useState } from "react";
import { planChunkedSave, type BulkSaveOrderItem } from "@/domain/schedule/bulkSaveOrder";
import { totalChunkReads, type ChunkCostItem } from "@/domain/schedule/chunkedSaveCost";
import type { TodayReadsResponse } from "@/domain/shared/firestoreQuota";
import { chunkedSaveNotice, readQuotaNotice } from "@/features/calendar/components/helpers/chunkedSave";
import { fetchTodayReads } from "@/services/firestore-usage.service";

const NONE: readonly ChunkCostItem[] = [];

/** 오늘 쓴 읽기 — 보낼 근무가 생긴 뒤에만 한 번 받는다(서비스가 1분 기억한다). 실패는 null(알리지 않는다). */
function useTodayReads(enabled: boolean): TodayReadsResponse | null {
  const [today, setToday] = useState<TodayReadsResponse | null>(null);
  // 받는 중에 보낼 근무가 잠시 비어도 결과를 버리지 않게 요청 여부만 기억한다(닫힌 뒤의 setState는 React가 무시한다).
  const requested = useRef(false);
  useEffect(() => {
    if (!enabled || requested.current) return;
    requested.current = true;
    fetchTodayReads().then(setToday, () => setToday(null));
  }, [enabled]);
  return today;
}

/** `existing`·`more` — 화면이 든 기존 근무(예: 대상 월 검증 조회 · 지난달 원본). */
export function useChunkedSavePlan(
  items: readonly BulkSaveOrderItem[],
  existing: readonly ChunkCostItem[],
  more: readonly ChunkCostItem[] = NONE,
): { pool: readonly ChunkCostItem[]; notice: string | null; quotaNotice: string | null } {
  const pool = useMemo(() => (more.length === 0 ? existing : [...existing, ...more]), [existing, more]);
  const plan = useMemo(() => planChunkedSave(items, pool), [items, pool]);
  const notice = useMemo(() => chunkedSaveNotice(plan), [plan]);
  const today = useTodayReads(items.length > 0);
  const quotaNotice = useMemo(() => readQuotaNotice(today, items.length > 0 ? totalChunkReads(plan.chunks) : 0), [today, plan, items.length]);
  return { pool, notice, quotaNotice };
}
