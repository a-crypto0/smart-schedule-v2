import { describe, expect, it } from "vitest";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";

describe("scheduleErrorMessage", () => {
  it("maps known server codes to actionable Korean guidance", () => {
    expect(scheduleErrorMessage(new Error("schedule-overlap"), "저장 실패")).toContain("겹쳐");
    expect(scheduleErrorMessage(new Error("schedule-rate-limit-exceeded"), "저장 실패")).toContain("잦습니다");
    expect(scheduleErrorMessage(new Error("daily-limit-exceeded"), "저장 실패")).toContain("일일 한도");
    expect(scheduleErrorMessage(new Error("inactive-client"), "저장 실패")).toContain("비활성화된 대상자");
    expect(scheduleErrorMessage(new Error("missing-token"), "저장 실패")).toContain("로그인");
    // 서버가 임시 비밀번호 계정을 막는다(B5-005) — 코드 대신 할 일을 알린다.
    expect(scheduleErrorMessage(new Error("must-change-password"), "저장 실패")).toContain("다시 로그인");
    // 락 경합(A3-024) — 서버 오류가 아니라 다시 시도하면 되는 상황이다.
    expect(scheduleErrorMessage(new Error("schedule-busy"), "저장 실패")).toContain("잠시 후 다시 시도");
  });

  it("groups invalid-* codes into an input guidance message", () => {
    expect(scheduleErrorMessage(new Error("invalid-time-range"), "저장 실패")).toContain("입력값");
    expect(scheduleErrorMessage(new Error("invalid-schedule-input"), "저장 실패")).toContain("입력값");
  });

  it("keeps unknown codes visible alongside the fallback for diagnosis", () => {
    expect(scheduleErrorMessage(new Error("something-unexpected"), "저장 중 오류가 발생했습니다."))
      .toBe("저장 중 오류가 발생했습니다. (something-unexpected)");
  });

  it("falls back cleanly when there is no message", () => {
    expect(scheduleErrorMessage(undefined, "저장 실패")).toBe("저장 실패");
    expect(scheduleErrorMessage(new Error(""), "저장 실패")).toBe("저장 실패");
  });
});
