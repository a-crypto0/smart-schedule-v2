// src/domain/admin/accountConsistency.test.ts
import { describe, expect, it, vi } from "vitest";
import {
  compensateAccountMutation,
  findAccountConsistencyIssues,
  revertAccountMutation,
} from "@/domain/admin/accountConsistency";

describe("findAccountConsistencyIssues", () => {
  it("누락 및 활성·이름 불일치를 찾는다", () => {
    expect(findAccountConsistencyIssues(
      [
        { uid: "a", disabled: false, displayName: "인증 이름" },
        { uid: "b", disabled: true },
      ],
      [
        { uid: "a", isActive: false, name: "문서 이름" },
        { uid: "c", isActive: true },
      ],
    )).toEqual([
      { kind: "active-mismatch", uid: "a", name: "문서 이름" },
      { kind: "name-mismatch", uid: "a", name: "문서 이름", authName: "인증 이름" },
      { kind: "missing-firestore", uid: "b" },
      { kind: "missing-auth", uid: "c" },
    ]);
  });

  it("사람을 알아보게 이름을 싣는다 — 문서 이름 먼저, 문서가 없으면 Auth 표시 이름", () => {
    expect(findAccountConsistencyIssues(
      [
        { uid: "auth-only", disabled: false, displayName: "가입만" },
        { uid: "off", disabled: true, displayName: "옛 표시" },
        { uid: "no-doc-name", disabled: true, displayName: "표시만" },
      ],
      [
        { uid: "off", isActive: true, name: "문서 사람" },
        { uid: "no-doc-name", isActive: true },
        { uid: "doc-only", isActive: true, name: "문서만" },
      ],
    )).toEqual([
      { kind: "missing-firestore", uid: "auth-only", name: "가입만" },
      { kind: "active-mismatch", uid: "off", name: "문서 사람" },
      { kind: "name-mismatch", uid: "off", name: "문서 사람", authName: "옛 표시" },
      { kind: "active-mismatch", uid: "no-doc-name", name: "표시만" },
      { kind: "missing-auth", uid: "doc-only", name: "문서만" },
    ]);
  });
});

describe("compensateAccountMutation", () => {
  it("보상이 성공하면 안전한 일반 오류를 반환한다", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(compensateAccountMutation(new Error("sdk detail"), async () => undefined))
      .rejects.toThrow("account-mutation-failed");
    errorSpy.mockRestore();
  });

  it("보상도 실패하면 수동 복구 필요 상태를 반환한다", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(compensateAccountMutation(new Error("first"), async () => { throw new Error("second"); }))
      .rejects.toThrow("account-consistency-repair-required");
    errorSpy.mockRestore();
  });
});

describe("revertAccountMutation", () => {
  it("판정이 막은 코드는 되돌린 뒤 그 코드 그대로 알린다", async () => {
    const compensate = vi.fn(async () => undefined);
    await expect(revertAccountMutation(new Error("cannot-remove-last-admin"), compensate, ["cannot-remove-last-admin"]))
      .rejects.toThrow("cannot-remove-last-admin");
    expect(compensate).toHaveBeenCalledTimes(1);
  });

  it("그 밖의 실패는 되돌린 뒤 일반 코드(account-mutation-failed)로 — SDK 원문을 내보내지 않는다", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(revertAccountMutation(new Error("13 INTERNAL"), async () => undefined, ["cannot-remove-last-admin"]))
      .rejects.toThrow("account-mutation-failed");
    errorSpy.mockRestore();
  });

  it("되돌리기가 실패하면 어느 쪽이든 운영자 복구 코드", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failing = async () => { throw new Error("auth down"); };
    await expect(revertAccountMutation(new Error("cannot-remove-last-admin"), failing, ["cannot-remove-last-admin"]))
      .rejects.toThrow("account-consistency-repair-required");
    await expect(revertAccountMutation(new Error("13 INTERNAL"), failing, ["cannot-remove-last-admin"]))
      .rejects.toThrow("account-consistency-repair-required");
    errorSpy.mockRestore();
  });
});
