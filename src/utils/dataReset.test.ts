import { describe, expect, it } from "vitest";
import {
  DATA_RESET_CONFIRM_TEXT,
  RESET_COLLECTIONS,
  RESET_COLLECTION_LABELS,
  chunkDocumentIds,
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
});
