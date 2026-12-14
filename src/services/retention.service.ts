// src/services/retention.service.ts — 관리 › 데이터 '오래된 기록 정리'(`POST /api/admin/retention` — 설계 D8-06 · 실행 목록 E59)
// 미리 보기는 읽기만(건수), 실행은 정리한다.
import type { RetentionCleanupResponse } from "@/domain/admin/retentionCleanup";
import { apiJson } from "./api-client";

export async function previewRetentionCleanup(): Promise<RetentionCleanupResponse> {
  return apiJson<RetentionCleanupResponse>("/api/admin/retention", {
    method: "POST",
    json: { apply: false },
    fallback: "retention-cleanup-failed",
  });
}

export async function applyRetentionCleanup(): Promise<RetentionCleanupResponse> {
  return apiJson<RetentionCleanupResponse>("/api/admin/retention", {
    method: "POST",
    json: { apply: true },
    fallback: "retention-cleanup-failed",
  });
}
