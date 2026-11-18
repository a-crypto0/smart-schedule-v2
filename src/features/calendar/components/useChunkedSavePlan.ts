// src/features/calendar/components/useChunkedSavePlan.ts
// 일괄 패널(지난달 복사·패턴 적용·CSV 가져오기)의 적용 전 안내 — 서비스(`saveSchedulesBatch`)와 같은 항목·같은 기존 근무로 보낼 순서
// (대상자별·날짜순)와 쓰기 상한(480)에 걸릴 묶음을 셈한다(`planChunkedSave`, B4-001 리뷰 반영). 패널은 돌려받은 `pool`을 저장에도 넘긴다 —
// 둘이 다른 근무로 셈하면 안내한 순서와 실제로 나가는 순서가 갈라진다.
import { useMemo } from "react";
import { planChunkedSave, type BulkSaveOrderItem } from "@/domain/schedule/bulkSaveOrder";
import type { ChunkCostItem } from "@/domain/schedule/chunkedSaveCost";
import { chunkedSaveNotice } from "@/features/calendar/components/helpers/chunkedSave";

const NONE: readonly ChunkCostItem[] = [];

/** `existing`·`more` — 화면이 든 기존 근무(예: 대상 월 검증 조회 · 지난달 원본). */
export function useChunkedSavePlan(
  items: readonly BulkSaveOrderItem[],
  existing: readonly ChunkCostItem[],
  more: readonly ChunkCostItem[] = NONE,
): { pool: readonly ChunkCostItem[]; notice: string | null } {
  const pool = useMemo(() => (more.length === 0 ? existing : [...existing, ...more]), [existing, more]);
  const notice = useMemo(() => chunkedSaveNotice(planChunkedSave(items, pool)), [items, pool]);
  return { pool, notice };
}
