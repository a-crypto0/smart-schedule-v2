// src/domain/schedule/vacantWorker.test.ts
import { describe, expect, it } from "vitest";
import { VACANT_WORKER_ID, VACANT_WORKER_NAME, isVacantWorkerId } from "./vacantWorker";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { validateScheduleInput } from "./scheduleValidation";

describe("vacantWorker", () => {
  it("recognises only the sentinel id as vacant", () => {
    expect(isVacantWorkerId(VACANT_WORKER_ID)).toBe(true);
    expect(isVacantWorkerId("worker1")).toBe(false);
    expect(isVacantWorkerId("")).toBe(false);
    expect(isVacantWorkerId(undefined)).toBe(false);
    expect(isVacantWorkerId(null)).toBe(false);
  });

  it("uses a displayable Korean name", () => {
    expect(VACANT_WORKER_NAME).toBe("공백");
  });

  it("passes as a valid Firestore document id (survives input validation)", () => {
    expect(isValidFirestoreDocumentId(VACANT_WORKER_ID)).toBe(true);
  });

  it("is accepted by validateScheduleInput as a workerId", () => {
    const input = {
      date: "2026-07-11",
      clientId: "client1",
      service: "활동지원",
      workerId: VACANT_WORKER_ID,
      startTime: "09:00",
      endTime: "12:00",
      note: "",
    };
    expect(validateScheduleInput(input)).toEqual(input);
  });
});
