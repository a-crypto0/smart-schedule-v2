import { describe, expect, it } from "vitest";
import {
  DATA_RESET_CONFIRM_TEXT,
  DATA_RESET_STALE_AFTER_MS,
  RESET_COLLECTIONS,
  RESET_COLLECTION_LABELS,
  chunkDocumentIds,
  isDataResetLockActive,
} from "@/utils/dataReset";

describe("data reset helpers", () => {
  it("includes operational collections but preserves users and settings", () => {
    expect(RESET_COLLECTIONS).toEqual([
      "schedules",
      "todos",
      "houseCoachShifts",
      "clients",
      "patterns",
      "holidays",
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
    const ids = Array.from({ length: 501 }, (_, index) => `doc-${index}`);

    const chunks = chunkDocumentIds(ids);

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toHaveLength(500);
    expect(chunks[1]).toEqual(["doc-500"]);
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
