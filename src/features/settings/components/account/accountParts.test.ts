// src/features/settings/components/account/accountParts.test.ts
// 계정 추가 실패 문구 — 서버가 원문 대신 코드만 보내므로(B5-017) 코드나 "Internal server error"가
// 관리자 토스트에 그대로 보이면 안 된다. 같은 아이디는 그 사실을 알려야 다시 시도하지 않는다.
import { describe, expect, it } from "vitest";
import type { AppUser } from "@/types";
import { accountCreateErrorMessage, accountErrorMessage, sameNameAccounts } from "./accountParts";

describe("accountCreateErrorMessage", () => {
  it("이미 있는 아이디는 그렇다고 알린다", () => {
    expect(accountCreateErrorMessage(new Error("login-id-taken"))).toBe("이미 사용 중인 아이디입니다.");
  });

  it.each([new Error("Internal server error"), { unexpected: true }, undefined])(
    "서버가 지운 예외·오류가 아닌 값(%s)은 일반 문구만",
    (error) => {
      expect(accountCreateErrorMessage(error)).toBe("계정을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.");
    },
  );

  // 서버 코드는 모두 오류 코드표에 있다 — 표에 없는 것은 화면이 만든 진단 코드·브라우저 원문뿐이고, 원격 지원을 위해 일반 문구 뒤에 붙인다(설계 D5-05).
  it("표에 없는 코드는 일반 문구 뒤에 진단용으로만 붙인다", () => {
    expect(accountCreateErrorMessage(new Error("some-unknown-code")))
      .toBe("계정을 만들지 못했습니다. 잠시 후 다시 시도해 주세요. (some-unknown-code)");
  });
});

// 관리자 안전장치(B5-015) — 계정 수정·사용 중지·가입 승인 실패의 새 코드도 우리말로.
describe("accountErrorMessage", () => {
  it.each([
    ["cannot-deactivate-self", "본인 계정은 사용 중지할 수 없습니다."],
    ["cannot-remove-last-admin", "남은 관리자가 없게 되어 바꿀 수 없습니다. 다른 관리자 계정을 먼저 켜 주세요."],
    ["cannot-remove-own-admin", "본인 계정의 관리자 역할은 제거할 수 없습니다."],
    ["signup-not-pending", "이미 처리된 가입 신청입니다. 화면을 새로 고쳐 주세요."],
  ])("%s", (code, message) => {
    expect(accountErrorMessage(new Error(code), "실패")).toBe(message);
  });

  it("모르는 오류는 넘겨받은 문구 뒤에 진단용으로 붙인다", () => {
    expect(accountErrorMessage(new Error("boom"), "변경 중 오류가 발생했습니다.")).toBe("변경 중 오류가 발생했습니다. (boom)");
    expect(accountErrorMessage(new Error("Internal server error"), "변경 중 오류가 발생했습니다.")).toBe("변경 중 오류가 발생했습니다.");
  });
});

describe("sameNameAccounts — 가입 승인 전 확인(B5-015)", () => {
  const user = (uid: string, name: string) => ({ uid, name, loginId: uid }) as AppUser;

  it("이름이 같은 다른 계정만 — 띄어쓰기는 무시하고 자기 자신은 뺀다", () => {
    const applicant = user("p1", "박 지원");
    const accounts = [applicant, user("w1", "박지원"), user("w2", "박지은"), user("w3", " 박지원 ")];
    expect(sameNameAccounts(accounts, applicant).map((account) => account.uid)).toEqual(["w1", "w3"]);
  });

  it("이름이 비어 있으면 아무것도 찾지 않는다", () => {
    expect(sameNameAccounts([user("p1", ""), user("w1", "")], user("p1", ""))).toEqual([]);
  });
});
