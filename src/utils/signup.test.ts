import { describe, expect, it } from "vitest";
import { validateSignupInput } from "./signup";

const valid = {
  loginId: "worker01",
  password: "secret1",
  name: "홍길동",
  roles: ["worker"],
};

describe("validateSignupInput", () => {
  it("정상 입력을 정규화해 반환한다", () => {
    expect(validateSignupInput({ ...valid, loginId: " worker01 ", name: " 홍길동 " })).toEqual({
      loginId: "worker01",
      password: "secret1",
      name: "홍길동",
      roles: ["worker"],
    });
  });

  it("겸직(코치+지원인력) 신청을 허용하고 우선순위 순으로 정렬한다", () => {
    expect(validateSignupInput({ ...valid, roles: ["worker", "coach", "worker"] }).roles)
      .toEqual(["coach", "worker"]);
  });

  it("admin 역할 신청은 절대 거부한다", () => {
    expect(() => validateSignupInput({ ...valid, roles: ["admin"] })).toThrow("admin-role-forbidden");
    // 다른 역할에 끼워 넣어도 거부
    expect(() => validateSignupInput({ ...valid, roles: ["worker", "admin"] })).toThrow("admin-role-forbidden");
  });

  it("유효한 역할이 없으면 invalid-roles", () => {
    expect(() => validateSignupInput({ ...valid, roles: [] })).toThrow("invalid-roles");
    expect(() => validateSignupInput({ ...valid, roles: ["superuser"] })).toThrow("invalid-roles");
    expect(() => validateSignupInput({ ...valid, roles: undefined })).toThrow("invalid-roles");
  });

  it("아이디는 영문+숫자 3~20자만 허용한다", () => {
    expect(() => validateSignupInput({ ...valid, loginId: "ab" })).toThrow("invalid-login-id");
    expect(() => validateSignupInput({ ...valid, loginId: "a".repeat(21) })).toThrow("invalid-login-id");
    expect(() => validateSignupInput({ ...valid, loginId: "한글아이디" })).toThrow("invalid-login-id");
    expect(() => validateSignupInput({ ...valid, loginId: "user@x" })).toThrow("invalid-login-id");
    expect(() => validateSignupInput({ ...valid, loginId: undefined })).toThrow("invalid-login-id");
  });

  it("비밀번호는 6자 이상이어야 한다", () => {
    expect(() => validateSignupInput({ ...valid, password: "12345" })).toThrow("invalid-password");
    expect(() => validateSignupInput({ ...valid, password: undefined })).toThrow("invalid-password");
  });

  it("이름은 비어 있거나 30자를 넘으면 거부한다", () => {
    expect(() => validateSignupInput({ ...valid, name: "  " })).toThrow("invalid-name");
    expect(() => validateSignupInput({ ...valid, name: "가".repeat(31) })).toThrow("invalid-name");
  });

  it("본문이 객체가 아니어도 안전하게 실패한다", () => {
    expect(() => validateSignupInput(null)).toThrow("invalid-login-id");
    expect(() => validateSignupInput("x")).toThrow("invalid-login-id");
  });
});
