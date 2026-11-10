import { describe, expect, it } from "vitest";
import { reportErrorMessage } from "@/utils/reportError";

describe("reportErrorMessage", () => {
  it("maps known server codes to Korean guidance", () => {
    expect(reportErrorMessage("missing-token")).toContain("다시 로그인");
    expect(reportErrorMessage("admin-required")).toContain("관리자 권한");
    expect(reportErrorMessage("active-user-required")).toContain("관리자 권한");
    expect(reportErrorMessage("invalid-report-params")).toContain("연/월");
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
