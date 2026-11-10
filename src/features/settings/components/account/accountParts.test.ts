// src/features/settings/components/account/accountParts.test.ts
// 계정 추가 실패 문구 — 서버가 원문 대신 코드만 보내므로(B5-017) 코드나 "Internal server error"가
// 관리자 토스트에 그대로 보이면 안 된다. 같은 아이디는 그 사실을 알려야 다시 시도하지 않는다.
import { describe, expect, it } from "vitest";
import { accountCreateErrorMessage } from "./accountParts";

describe("accountCreateErrorMessage", () => {
  it("이미 있는 아이디는 그렇다고 알린다", () => {
    expect(accountCreateErrorMessage(new Error("login-id-taken"))).toBe("이미 사용 중인 아이디입니다.");
  });

  it.each([new Error("Internal server error"), new Error("some-unknown-code"), "문자열 예외"])(
    "모르는 오류(%s)는 코드·영문 없이 일반 문구",
    (error) => {
      const message = accountCreateErrorMessage(error);
      expect(message).toBe("계정을 만들지 못했습니다. 잠시 후 다시 시도해주세요.");
    },
  );
});
