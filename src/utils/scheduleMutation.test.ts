import { describe, expect, it } from "vitest";
import {
  calcCareCoachUsedHours,
  isSchedulableClient,
  isValidDateString,
  isValidFirestoreDocumentId,
  isValidTimeString,
  resolveCareCoachAnnualLimit,
} from "./scheduleMutation";

describe("schedule mutation validation", () => {
  it("rejects normalized invalid dates and times outside clock ranges", () => {
    expect(isValidDateString("2026-02-28")).toBe(true);
    expect(isValidDateString("2026-02-31")).toBe(false);
    expect(isValidTimeString("23:59")).toBe(true);
    expect(isValidTimeString("09:99")).toBe(false);
    expect(isValidTimeString("24:00")).toBe(false);
  });

  it("allows schedule mutation targets only while the client remains active", () => {
    const client = {
      id: "c1",
      name: "Client",
      assignedStaffIds: [],
      isActive: true,
      createdAt: "2026-05-25T00:00:00.000Z",
    };
    expect(isSchedulableClient(client)).toBe(true);
    expect(isSchedulableClient({ ...client, isActive: false })).toBe(false);
    expect(isSchedulableClient(undefined)).toBe(false);
  });

  it("rejects Firestore-reserved or path-like document IDs from API inputs", () => {
    expect(isValidFirestoreDocumentId("client-1")).toBe(true);
    expect(isValidFirestoreDocumentId("__reserved__")).toBe(false);
    expect(isValidFirestoreDocumentId("client/child")).toBe(false);
    expect(isValidFirestoreDocumentId("")).toBe(false);
  });

  it("checks annual usage from the full post-mutation schedule state", () => {
    expect(calcCareCoachUsedHours("c1", [
      { clientId: "c1", service: "돌봄코치", hours: 150 },
      { clientId: "c1", service: "돌봄코치", hours: 150 },
      { clientId: "c2", service: "돌봄코치", hours: 10 },
    ])).toBe(300);
  });

  it("rejects malformed care coach annual limits instead of bypassing the cap", () => {
    expect(resolveCareCoachAnnualLimit({})).toBe(240);
    expect(resolveCareCoachAnnualLimit({ 돌봄코치AnnualLimit: 300 })).toBe(300);
    expect(() => resolveCareCoachAnnualLimit({ 돌봄코치AnnualLimit: "unlimited" })).toThrow("invalid-client-limit");
    expect(() => resolveCareCoachAnnualLimit({ 돌봄코치AnnualLimit: -1 })).toThrow("invalid-client-limit");
  });
});
