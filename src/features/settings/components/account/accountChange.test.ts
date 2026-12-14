// src/features/settings/components/account/accountChange.test.ts
// 계정 사용 중지·다시 켜기·역할 변경의 확인 창 내용(설계 D4-02 ①④) — 언제 묻고, 무엇을 세고, 무엇을 알리는가.
// staff → worker는 담당 배열을 함께 써서 예전 담당 대상자 전부에 지원인력으로 배정할 수 있게 되므로 알린다.
import { describe, expect, it } from "vitest";
import type { AppUser, UserRole } from "@/types";
import { describeAccountChange, diffRoles, followUpWantsFor, leftoverWantsFor, roleChangeNeedsConfirm } from "./accountChange";

const account = (roles: UserRole[]): AppUser =>
  ({ uid: "u1", loginId: "u1", name: "김가순", role: roles[0], roles, isActive: true } as AppUser);

describe("roleChangeNeedsConfirm", () => {
  it.each([
    [["worker"], ["worker", "coach"], false, "주거코치를 더하기만"],
    [["staff"], ["staff", "admin"], false, "관리자를 더하기만"],
    [["staff"], ["worker"], true, "사회복지사 → 지원인력"],
    [["coach"], ["coach", "worker"], true, "지원인력을 더함(담당 목록을 쓴다)"],
    [["worker"], ["staff", "worker"], true, "사회복지사를 더함"],
    [["admin", "worker"], ["worker"], true, "관리자를 뺌"],
    [["worker"], ["worker"], false, "그대로"],
  ] as [UserRole[], UserRole[], boolean, string][])("%j → %j는 %s (%s)", (before, after, expected) => {
    expect(roleChangeNeedsConfirm(account(before), after)).toBe(expected);
  });

  it("diffRoles는 더한 것과 뺀 것을 나눈다", () => {
    expect(diffRoles(["staff", "coach"], ["coach", "worker"])).toEqual({ added: ["worker"], removed: ["staff"] });
  });
});

describe("followUpWantsFor — 그 변경으로 뜻이 바뀌는 것만 센다", () => {
  it("사용 중지·다시 켜기는 가진 역할대로", () => {
    expect(followUpWantsFor(account(["worker"]), { kind: "deactivate" })).toEqual({ schedules: true, coachShifts: false, assignedClients: true });
    expect(followUpWantsFor(account(["coach"]), { kind: "reactivate" })).toEqual({ schedules: false, coachShifts: true, assignedClients: false });
    expect(followUpWantsFor(account(["admin"]), { kind: "deactivate" })).toEqual({ schedules: false, coachShifts: false, assignedClients: false });
  });

  it("역할 변경은 뺀 역할의 근무와, 담당을 쓰는 역할이 바뀔 때의 담당 대상자", () => {
    expect(followUpWantsFor(account(["coach", "worker"]), { kind: "roles", roles: ["coach"] }))
      .toEqual({ schedules: true, coachShifts: false, assignedClients: true });
    expect(followUpWantsFor(account(["staff"]), { kind: "roles", roles: ["worker"] }))
      .toEqual({ schedules: false, coachShifts: false, assignedClients: true });
    // 담당을 쓰지 않던 계정은 담당 대상자가 없다 — 세지 않는다.
    expect(followUpWantsFor(account(["coach"]), { kind: "roles", roles: ["worker"] }))
      .toEqual({ schedules: false, coachShifts: true, assignedClients: false });
  });

  it("남는 키 — 근무 불가는 지원인력·주거코치, 연차 부여일수는 관리자·사회복지사", () => {
    expect(leftoverWantsFor(account(["worker"]))).toEqual({ availability: true, entitlement: false });
    expect(leftoverWantsFor(account(["staff", "coach"]))).toEqual({ availability: true, entitlement: true });
    expect(leftoverWantsFor(account(["admin"]))).toEqual({ availability: false, entitlement: true });
  });
});

describe("describeAccountChange", () => {
  it("사용 중지 — 남은 근무는 다시 저장할 수 없고 담당은 대상자 화면에서 뺀다. 0건은 줄을 쓰지 않는다", () => {
    const text = describeAccountChange(account(["worker", "coach"]), { kind: "deactivate" }, { schedules: 3, coachShifts: 0, assignedClients: 2 }, "12월 10일");
    expect(text.title).toBe('"김가순" 사용 중지');
    expect(text.confirmLabel).toBe("사용 중지");
    expect(text.lines).toEqual([
      "12월 10일부터의 근무 3건 — 다시 저장할 수 없습니다(지우기는 됩니다). 근무표에서 다른 사람으로 바꾸세요.",
      "담당 대상자 2명 — 대상자 화면의 담당자 칸에 '사용 중지'로 보이고, 거기서 뺄 수 있습니다.",
    ]);
  });

  it("다시 켜기 — 담당이 그대로 돌아온다", () => {
    const text = describeAccountChange(account(["staff"]), { kind: "reactivate" }, { assignedClients: 5 }, "12월 10일");
    expect(text.lines).toEqual(["담당 대상자 5명 — 담당이 그대로 돌아옵니다. 맡지 않을 대상자는 대상자 화면에서 빼세요."]);
    expect(text.confirmLabel).toBe("다시 켜기");
  });

  it("사회복지사 → 지원인력은 담당 목록을 함께 쓴다고 알린다(D4-02 ④)", () => {
    const text = describeAccountChange(account(["staff"]), { kind: "roles", roles: ["worker"] }, { assignedClients: 7 }, "12월 10일");
    expect(text.intro).toBe("사회복지사 → 지원인력");
    expect(text.lines[0]).toMatch(/^담당 대상자 7명 — 담당 목록은 사회복지사와 지원인력이 함께 씁니다\. 이 대상자들의 근무에 이 사람을 지원인력으로 배정할 수 있게 됩니다/);
  });

  it("지원인력 → 사회복지사는 대상자를 고칠 수 있게 된다고, 담당 역할을 모두 빼면 더는 맡을 수 없다고 알린다", () => {
    expect(describeAccountChange(account(["worker"]), { kind: "roles", roles: ["staff"] }, { schedules: 0, assignedClients: 1 }, "")
      .lines).toEqual(["담당 대상자 1명 — 사회복지사로서 이 대상자들의 근무표와 설정을 고칠 수 있게 됩니다. 맡지 않을 대상자는 계정 수정 창에서 빼세요."]);
    expect(describeAccountChange(account(["worker", "coach"]), { kind: "roles", roles: ["coach"] }, { schedules: 2, assignedClients: 1 }, "12월 10일")
      .lines).toEqual([
      "12월 10일부터의 근무 2건 — 다시 저장할 수 없습니다(지우기는 됩니다). 근무표에서 다른 사람으로 바꾸세요.",
      "담당 대상자 1명 — 담당 목록에는 남지만 이 계정은 더는 맡을 수 없습니다. 대상자 화면에서 빼세요.",
    ]);
  });

  it("관리자를 빼면 권한이 빠진다고 알린다 — 건수를 못 받았어도(null) 이 줄은 있다", () => {
    expect(describeAccountChange(account(["admin", "staff"]), { kind: "roles", roles: ["staff"] }, null, "").lines)
      .toEqual(["관리자 권한이 빠집니다 — 관리 화면 대부분에 들어갈 수 없게 됩니다."]);
  });
});
