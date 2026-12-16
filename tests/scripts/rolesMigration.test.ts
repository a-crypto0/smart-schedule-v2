// tests/scripts/rolesMigration.test.ts
// `migrate:roles` 계획 — roles 백필 대상과, 같은 배치에서 함께 고칠 인력 디렉터리 항목(설계 D2-02 — E7 ③).
// 백필만으로는 항목이 바뀌지 않으므로(역할은 `getUserRoles`가 옛 `role`로 폴백) 디렉터리는 이미 낡은 항목만 고친다.
import { describe, expect, it } from "vitest";
import { planRolesMigration } from "../../scripts/lib/rolesMigration";

const ACTIVE_WORKER = { name: "김지원", role: "worker", isActive: true, createdAt: "2026-01-01T00:00:00.000Z" };

function directory(entries: Record<string, unknown>, complete = true) {
  return { entries, ...(complete && { complete: true }), updatedAt: "2026-12-01T00:00:00.000Z" };
}

describe("planRolesMigration", () => {
  it("roles가 없거나 고칠 모양이면 [role]로, 이미 유효하면 건너뛰고, 아는 역할이 없으면 무효로", () => {
    const plan = planRolesMigration([
      { id: "a", data: { role: "staff" } },
      { id: "b", data: { role: "worker", roles: ["worker"] } },
      { id: "c", data: { role: "worker", roles: ["worker", "bogus"] } },
      { id: "d", data: { role: "nobody" } },
      { id: "e", data: { role: "coach", roles: [] } },
    ], undefined);
    expect(plan.updates.map(({ id, beforeRoles, roles }) => ({ id, beforeRoles, roles }))).toEqual([
      { id: "a", beforeRoles: null, roles: ["staff"] },
      { id: "c", beforeRoles: ["worker", "bogus"], roles: ["worker"] },
      { id: "e", beforeRoles: [], roles: ["coach"] },
    ]);
    expect(plan.skipped).toBe(1);
    expect(plan.invalid).toEqual(["d"]);
  });

  it("디렉터리 항목이 이미 맞으면 고치지 않는다 — 키 순서는 보지 않는다", () => {
    const plan = planRolesMigration([{ id: "w1", data: ACTIVE_WORKER }], directory({
      w1: { createdAt: "2026-01-01T00:00:00.000Z", roles: ["worker"], name: "김지원" },
    }));
    expect(plan.directoryIncomplete).toBe(false);
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].directory).toBeUndefined();
  });

  it("낡은 항목(이름이 다르거나 빠진 활성 인력)은 고친 문서에서 나올 항목으로", () => {
    const plan = planRolesMigration([
      { id: "w1", data: ACTIVE_WORKER },
      { id: "w2", data: { ...ACTIVE_WORKER, name: "박지원" } },
    ], directory({ w1: { name: "옛 이름", roles: ["worker"], createdAt: "2026-01-01T00:00:00.000Z" } }));
    expect(plan.updates.map((update) => update.directory)).toEqual([
      { before: { name: "옛 이름", roles: ["worker"], createdAt: "2026-01-01T00:00:00.000Z" }, after: { name: "김지원", roles: ["worker"], createdAt: "2026-01-01T00:00:00.000Z" } },
      { before: null, after: { name: "박지원", roles: ["worker"], createdAt: "2026-01-01T00:00:00.000Z" } },
    ]);
  });

  it("디렉터리 대상이 아닌데(사용 중지·사회복지사) 항목이 남아 있으면 지운다 — 없으면 그대로", () => {
    const plan = planRolesMigration([
      { id: "w1", data: { ...ACTIVE_WORKER, isActive: false } },
      { id: "s1", data: { name: "사회복지사", role: "staff", isActive: true } },
    ], directory({ w1: { name: "김지원", roles: ["worker"] } }));
    expect(plan.updates.map((update) => update.directory)).toEqual([
      { before: { name: "김지원", roles: ["worker"] }, after: null },
      undefined,
    ]);
  });

  it("디렉터리가 완성본이 아니면(없음·조각) 견주지 않는다 — 앱이 원본에서 다시 만든다", () => {
    for (const doc of [undefined, directory({ w1: { name: "옛 이름", roles: ["worker"] } }, false)]) {
      const plan = planRolesMigration([{ id: "w1", data: ACTIVE_WORKER }], doc);
      expect(plan.directoryIncomplete).toBe(true);
      expect(plan.updates[0].directory).toBeUndefined();
    }
  });
});
