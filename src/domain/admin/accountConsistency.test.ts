import { describe, expect, it, vi } from "vitest";
import {
  compensateAccountMutation,
  findAccountConsistencyIssues,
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
      { kind: "active-mismatch", uid: "a" },
      { kind: "name-mismatch", uid: "a" },
      { kind: "missing-firestore", uid: "b" },
      { kind: "missing-auth", uid: "c" },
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
