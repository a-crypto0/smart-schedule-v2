// src/utils/reportError.test.ts
import { describe, expect, it } from "vitest";
import { reportErrorMessage } from "@/utils/reportError";

describe("reportErrorMessage", () => {
  it("maps known server codes to Korean guidance", () => {
    expect(reportErrorMessage("missing-token")).toContain("다시 로그인");
    expect(reportErrorMessage("admin-required")).toBe("관리자만 할 수 있습니다.");
    // 사용 중지된 계정은 권한 문제가 아니라 끝난 세션이다 — 끝난 세션 안내와 같은 말(설계 D5-05).
    expect(reportErrorMessage("active-user-required")).toBe("계정이 사용 중지되었습니다. 관리자에게 문의하세요.");
    expect(reportErrorMessage("invalid-report-params")).toContain("연/월");
  });

  // 로그인 만료(401 `invalid-token`)는 조회 조건 오류가 아니다 — 예전에는 `invalid-` 묶음으로 "연/월이 올바르지 않습니다"가 떴다.
  it("invalid-token은 조회 조건 안내가 아니라 다시 로그인 안내다", () => {
    expect(reportErrorMessage("invalid-token")).toBe("로그인이 만료되었습니다. 다시 로그인해 주세요.");
    expect(reportErrorMessage("invalid-token")).toBe(reportErrorMessage("missing-token"));
  });

  it("flags missing Firebase Admin credentials as a server config issue", () => {
    // 서버는 원문 대신 코드만 보낸다(B5-017).
    expect(reportErrorMessage("server-credentials-missing")).toContain("서버 설정이 누락");
  });

  it("모르는 원문은 기본 문구 뒤에 진단용으로, 빈 값·서버가 지운 예외는 기본 문구만", () => {
    expect(reportErrorMessage("Something unexpected")).toBe("리포트를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요. (Something unexpected)");
    expect(reportErrorMessage("")).toBe("리포트를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
    expect(reportErrorMessage(undefined)).toBe("리포트를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
    expect(reportErrorMessage("Internal server error")).toBe("리포트를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
  });
});
