// src/utils/reportError.test.ts
import { describe, expect, it } from "vitest";
import { reportErrorMessage } from "@/utils/reportError";

describe("reportErrorMessage", () => {
  it("maps known server codes to Korean guidance", () => {
    expect(reportErrorMessage("missing-token")).toContain("다시 로그인");
    expect(reportErrorMessage("admin-required")).toContain("관리자 권한");
    expect(reportErrorMessage("active-user-required")).toContain("관리자 권한");
    expect(reportErrorMessage("invalid-report-params")).toContain("연/월");
  });

  // 로그인 만료(401 `invalid-token`)는 조회 조건 오류가 아니다 — 예전에는 `invalid-` 묶음으로 "연/월이 올바르지 않습니다"가 떴다.
  it("invalid-token은 조회 조건 안내가 아니라 다시 로그인 안내다", () => {
    expect(reportErrorMessage("invalid-token")).toBe("로그인 정보가 만료됐습니다. 다시 로그인한 뒤 시도해주세요.");
    expect(reportErrorMessage("invalid-token")).toBe(reportErrorMessage("missing-token"));
  });

  it("flags missing Firebase Admin credentials as a server config issue", () => {
    const raw = "Firebase Admin credentials are missing. Configure FIREBASE_SERVICE_ACCOUNT_KEY...";
    expect(reportErrorMessage(raw)).toContain("서버 설정이 누락");
    // 서버는 이제 원문 대신 코드만 보낸다(B5-017).
    expect(reportErrorMessage("server-credentials-missing")).toContain("서버 설정이 누락");
  });

  it("passes through unknown messages and handles empty input", () => {
    expect(reportErrorMessage("Something unexpected")).toBe("Something unexpected");
    expect(reportErrorMessage("")).toContain("알 수 없는");
    expect(reportErrorMessage(undefined)).toContain("알 수 없는");
  });
});
