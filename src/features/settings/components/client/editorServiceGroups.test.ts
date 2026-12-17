// src/features/settings/components/client/editorServiceGroups.test.ts
// 숨기는 묶음은 값이 모두 빈 것뿐이어야 한다 — 값이 든 묶음을 숨기면 저장은 그대로 되지만 사람이 그 값을 볼 길이 없다.
import { describe, expect, it } from "vitest";
import { clientEditorFieldsFromClient } from "@/domain/client/clientEditorForm";
import type { Client } from "@/types";
import { EDITOR_SERVICE_GROUPS, isServiceGroupInUse, usedServiceGroups } from "@/features/settings/components/client/editorServiceGroups";

const fields = (patch: Partial<Client> = {}) =>
  clientEditorFieldsFromClient({ id: "c", name: "대상자", isActive: true, createdAt: "", assigneeIds: [], ...patch } as Client);

describe("usedServiceGroups", () => {
  it("빈 대상자는 아무 묶음도 열지 않는다(이월 시작월 기본값은 세지 않는다)", () => {
    expect(usedServiceGroups(fields())).toEqual([]);
  });

  it("묶음 순서는 카드 순서다 — 활동지원 · 장기요양 · 주간활동 · 그 밖", () => {
    expect(EDITOR_SERVICE_GROUPS.slice(0, 3)).toEqual(["활동지원", "장기요양", "주간활동"]);
    expect(EDITOR_SERVICE_GROUPS).toEqual(expect.arrayContaining(["시니어", "돌봄코치", "일용근로", "자부담"]));
  });

  it("값이 든 서비스만 연다", () => {
    const form = fields({
      activitySupportVoucher: { metro: 20 },
      serviceLimits: { 시니어: 12, 자부담: 10 },
    });
    expect(usedServiceGroups(form)).toEqual(["활동지원", "시니어", "자부담"]);
  });

  it("장기요양은 등급·데이케어 가산·방문 시간 중 하나만 있어도 연다", () => {
    expect(isServiceGroupInUse("장기요양", fields({ longTermCareGrade: "3등급" }))).toBe(true);
    expect(isServiceGroupInUse("장기요양", fields({ longTermCareDaycareBonus: true }))).toBe(true);
    expect(isServiceGroupInUse("장기요양", fields({ serviceLimits: { 방문목욕: 4 } }))).toBe(true);
  });

  it("활동지원은 이월·명절 추가·자정 분할만 있어도 연다", () => {
    expect(isServiceGroupInUse("활동지원", fields({ activitySupportInitialCarryover: 5 }))).toBe(true);
    expect(isServiceGroupInUse("활동지원", fields({ activitySupportLunarHolidayExtraHours: 8 }))).toBe(true);
    expect(isServiceGroupInUse("활동지원", fields({ splitBonusAtMidnight: true }))).toBe(true);
  });

  it("주간활동은 확장형만, 돌봄코치는 연간 풀만 있어도 연다", () => {
    expect(isServiceGroupInUse("주간활동", fields({ dayActivityExtendedHours: 20 }))).toBe(true);
    expect(isServiceGroupInUse("돌봄코치", fields({ careCoachAnnualLimit: 240 }))).toBe(true);
    expect(isServiceGroupInUse("시니어", fields({ careCoachAnnualLimit: 240 }))).toBe(false);
  });
});
