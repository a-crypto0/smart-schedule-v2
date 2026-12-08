// src/utils/operationError.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeOperationError, firestoreErrorCode } from "./operationError";

describe("firestoreErrorCode", () => {
  it("FirestoreError 형태에서 code를 뽑는다", () => {
    // 실제 Firestore 오류는 code가 접두사 없는 문자열이다("auth/..."와 다르다).
    expect(firestoreErrorCode({ name: "FirebaseError", code: "permission-denied" })).toBe("permission-denied");
  });

  it("code가 없거나 문자열이 아니면 undefined", () => {
    expect(firestoreErrorCode(new Error("boom"))).toBeUndefined();
    expect(firestoreErrorCode({ code: 7 })).toBeUndefined();
    expect(firestoreErrorCode({ code: "" })).toBeUndefined();
    expect(firestoreErrorCode(null)).toBeUndefined();
    expect(firestoreErrorCode("permission-denied")).toBeUndefined();
  });
});

describe("describeOperationError", () => {
  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("원인을 항상 콘솔에 남긴다 — 이게 없어서 진단이 불가능했다", () => {
    const error = { code: "permission-denied" };
    describeOperationError("fetchSchedulesForMutationDate", error);
    expect(console.error).toHaveBeenCalledWith(
      "작업 오류(fetchSchedulesForMutationDate):",
      error,
    );
  });

  it("아는 코드는 사람 말 + 코드를 함께 붙인다", () => {
    expect(describeOperationError("ctx", { code: "resource-exhausted" }))
      .toBe(" — 오늘 사용량 한도를 초과했습니다(관리자 문의). (resource-exhausted)");
    expect(describeOperationError("ctx", { code: "failed-precondition" }))
      .toContain("색인");
    expect(describeOperationError("ctx", { code: "permission-denied" }))
      .toContain("권한");
  });

  it("모르는 코드는 코드만 그대로 보여준다", () => {
    expect(describeOperationError("ctx", { code: "internal" })).toBe(" — 오류 코드: internal");
  });

  it("코드가 없으면 빈 문자열 — 기존 메시지를 그대로 쓰게 한다", () => {
    expect(describeOperationError("ctx", new Error("CSV 파싱 실패"))).toBe("");
  });
});
