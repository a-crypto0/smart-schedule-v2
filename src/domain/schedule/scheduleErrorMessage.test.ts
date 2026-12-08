// src/domain/schedule/scheduleErrorMessage.test.ts
import { describe, expect, it } from "vitest";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";

describe("scheduleErrorMessage", () => {
  it("maps known server codes to actionable Korean guidance", () => {
    expect(scheduleErrorMessage(new Error("schedule-overlap"), "저장 실패")).toContain("겹쳐");
    expect(scheduleErrorMessage(new Error("schedule-rate-limit-exceeded"), "저장 실패")).toContain("잦습니다");
    expect(scheduleErrorMessage(new Error("daily-limit-exceeded"), "저장 실패")).toContain("일일 한도");
    expect(scheduleErrorMessage(new Error("inactive-client"), "저장 실패")).toContain("비활성화된 대상자");
    // 사회복지사가 지운 대상자의 근무를 고치거나 지우려 했다(사용자 결정 2026-11-25) — 코드가 그대로 보이지 않게.
    expect(scheduleErrorMessage(new Error("client-not-found"), "삭제 실패")).toBe("대상자를 찾을 수 없습니다. 화면을 새로고침해 주세요.");
    expect(scheduleErrorMessage(new Error("missing-token"), "저장 실패")).toContain("로그인");
    // 서버가 임시 비밀번호 계정을 막는다(B5-005) — 코드 대신 할 일을 알린다.
    expect(scheduleErrorMessage(new Error("must-change-password"), "저장 실패")).toContain("다시 로그인");
    // 락 경합(A3-024) — 서버 오류가 아니라 다시 시도하면 되는 상황이다.
    expect(scheduleErrorMessage(new Error("schedule-busy"), "저장 실패")).toContain("잠시 후 다시 시도");
    // 주거코치 주 52시간 초과(A2-042) — 예전에는 "저장 실패 (coach-weekly-hour-limit-exceeded)"처럼 코드가 그대로 보였다.
    expect(scheduleErrorMessage(new Error("coach-weekly-hour-limit-exceeded"), "저장 실패")).toContain("52시간");
  });

  // 로그인 만료(서버 401 `invalid-token`, 웹 SDK 갱신 거부도 api-client가 이 코드로 준다)는 `invalid-` 묶음이 아니다(사용자 결정 2026-11-18).
  // 예전에는 "입력값이 올바르지 않아 … 시간·날짜를 다시 확인해 주세요"로 번역됐다.
  it("invalid-token은 입력값 안내가 아니라 다시 로그인 안내다", () => {
    const message = scheduleErrorMessage(new Error("invalid-token"), "저장 실패");
    expect(message).toBe("로그인이 만료되었습니다. 다시 로그인해 주세요.");
    expect(message).toBe(scheduleErrorMessage(new Error("missing-token"), "저장 실패"));
  });

  it("invalid-* 코드도 코드마다 표의 문구다 — 무엇을 다시 볼지 알린다", () => {
    expect(scheduleErrorMessage(new Error("invalid-time-range"), "저장 실패")).toContain("시각");
    expect(scheduleErrorMessage(new Error("invalid-schedule-input"), "저장 실패")).toContain("입력값");
    // 근무 경로가 던지는데 화면 표에 없어 묶음 문구로만 보이던 코드(E28).
    expect(scheduleErrorMessage(new Error("invalid-schedule-ids"), "저장 실패")).toContain("근무 목록");
    expect(scheduleErrorMessage(new Error("invalid-client-limit"), "저장 실패")).toContain("연간 한도 값");
  });

  it("서버가 지운 예외(Internal server error)는 기본 문구만", () => {
    expect(scheduleErrorMessage(new Error("Internal server error"), "저장 실패")).toBe("저장 실패");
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
