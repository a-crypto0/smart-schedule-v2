import { describe, expect, it } from "vitest";
import {
  DATA_RESET_CONFIRM_TEXT,
  DATA_RESET_STALE_AFTER_MS,
  RESET_COLLECTIONS,
  RESET_COLLECTION_LABELS,
  chunkDocumentIds,
  MAX_DATA_RESET_DELETES_PER_BATCH,
  isDataResetLockActive,
} from "@/domain/admin/dataReset";

describe("data reset helpers", () => {
  it("includes operational collections but preserves users and settings", () => {
    expect(RESET_COLLECTIONS).toEqual([
      "schedules",
      "scheduleVersions",
      "todos",
      "houseCoachShifts",
      "clients",
      "patterns",
      "holidays",
      "holidayIndex",
      "unitPrices",
      "staffAttendance",
      "scheduleMutationLocks",
      "scheduleMutationRateLimits",
      "reportCaches",
      "reportSources",
    ]);
    expect(RESET_COLLECTIONS).not.toContain("users");
    expect(RESET_COLLECTIONS).not.toContain("settings");
  });

  it("labels every reset collection so the UI list cannot drift from reality", () => {
    RESET_COLLECTIONS.forEach((col) => {
      expect(RESET_COLLECTION_LABELS[col]).toBeTruthy();
    });
    expect(RESET_COLLECTION_LABELS.staffAttendance).toContain("근태");
  });

  it("uses a non-empty confirmation phrase", () => {
    expect(DATA_RESET_CONFIRM_TEXT.length).toBeGreaterThan(0);
  });

  it("chunks document ids into Firestore batch-sized pages", () => {
    const size = MAX_DATA_RESET_DELETES_PER_BATCH;
    const ids = Array.from({ length: size + 1 }, (_, index) => `doc-${index}`);

    const chunks = chunkDocumentIds(ids);

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toHaveLength(size);
    expect(chunks[1]).toEqual([`doc-${size}`]);
  });

  it("최근 실행 잠금만 활성 상태로 판단해 중단 작업을 재개할 수 있게 한다", () => {
    const now = Date.parse("2026-07-15T10:00:00.000Z");
    expect(isDataResetLockActive({ status: "running", updatedAt: "2026-07-15T09:59:00.000Z" }, now)).toBe(true);
    expect(isDataResetLockActive({
      status: "running",
      updatedAt: new Date(now - DATA_RESET_STALE_AFTER_MS - 1).toISOString(),
    }, now)).toBe(false);
    expect(isDataResetLockActive({ status: "failed", updatedAt: "2026-07-15T09:59:00.000Z" }, now)).toBe(false);
  });
});

describe("chunkDocumentIds — Firestore 배치 상한", () => {
  it("한 청크가 499건을 넘지 않는다 (카운터 update 1건 자리 확보)", () => {
    // 호출부가 청크마다 batch.update로 진행상황을 1건 더 쓴다. 500이면 커밋이 항상 실패해
    // 문서 500건 이상인 컬렉션의 초기화가 부분 삭제 후 failed로 끝났다.
    const ids = Array.from({ length: 1200 }, (_, index) => `doc-${index}`);
    const chunks = chunkDocumentIds(ids);
    expect(Math.max(...chunks.map((chunk) => chunk.length + 1))).toBeLessThanOrEqual(500);
    expect(chunks.flat()).toHaveLength(1200);
  });
});
