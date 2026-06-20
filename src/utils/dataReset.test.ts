import { describe, expect, it } from "vitest";
import { RESET_COLLECTIONS, chunkDocumentIds } from "./dataReset";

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

  it("chunks document ids into Firestore batch-sized pages", () => {
    const ids = Array.from({ length: 501 }, (_, index) => `doc-${index}`);

    const chunks = chunkDocumentIds(ids);

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toHaveLength(500);
    expect(chunks[1]).toEqual(["doc-500"]);
  });
});
