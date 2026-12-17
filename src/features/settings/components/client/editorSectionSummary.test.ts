// src/features/settings/components/client/editorSectionSummary.test.ts
// 대상자 편집 요약 줄의 글·오류 묶음·고친 묶음(사용자 결정 2026-12-17). 화면 테스트는 ClientInlineEditor.test가 본다.
import { describe, expect, it } from "vitest";
import { clientEditorFieldsFromClient, type ClientEditorFields } from "@/domain/client/clientEditorForm";
import {
  ASSIGNEE_SECTION, AVAILABILITY_SECTION, TEAM_SECTION, changedSections, sectionOfErrorKey, sectionSummary, sectionsWithErrors,
} from "@/features/settings/components/client/editorSectionSummary";
import type { Client } from "@/types";

const fields = (client: Partial<Client> = {}): ClientEditorFields =>
  clientEditorFieldsFromClient({ id: "c1", name: "홍길동", isActive: true, createdAt: "", assigneeIds: [], ...client } as Client);

describe("sectionSummary", () => {
  it("활동지원 — 월 합계와 재원, 이월 시작, 명절 추가, 자정 분할", () => {
    const form = fields({
      activitySupportVoucher: { national: 120, district: 10 },
      activitySupportCarryoverStartYear: 2026,
      activitySupportCarryoverStartMonth: 3,
      activitySupportInitialCarryover: 5,
      activitySupportLunarHolidayExtraHours: 8,
      splitBonusAtMidnight: true,
    });
    expect(sectionSummary("활동지원", form)).toEqual(["월 130h (복지부 120 + 지역구 10)", "이월 2026년 3월부터 5h", "명절 추가 8h", "자정 분할"]);
  });

  it("활동지원 — 바우처가 없으면 그렇게, 연도 없는 이월 시작값은 해마다 다시 시작한다고", () => {
    expect(sectionSummary("활동지원", fields())).toEqual(["바우처 시간 없음"]);
    const reseeding = fields({ activitySupportVoucher: { national: 100 }, activitySupportCarryoverStartMonth: 4, activitySupportInitialCarryover: 6 });
    expect(sectionSummary("활동지원", reseeding)).toEqual(["월 100h (복지부 100)", "이월 매년 4월 6h로 다시 시작"]);
  });

  it("장기요양 — 등급, 가산이 있는 등급에서만 데이케어 가산, 방문 서비스 시간", () => {
    expect(sectionSummary("장기요양", fields({ longTermCareGrade: "3등급", longTermCareDaycareBonus: true, serviceLimits: { 방문요양: 30 } })))
      .toEqual(["3등급", "데이케어 가산", "방문요양 30h"]);
    expect(sectionSummary("장기요양", fields({ longTermCareGrade: "인지지원등급", longTermCareDaycareBonus: true }))).toEqual(["인지지원등급"]);
    expect(sectionSummary("장기요양", fields())).toEqual(["등급 없음"]);
  });

  it("그 밖의 서비스 — 단위(h·회)와 확장형·연간 풀, 비면 '한도 없음'", () => {
    const form = fields({ serviceLimits: { 주간활동: 100, 시니어: 12, 돌봄코치: 59 }, dayActivityExtendedHours: 20, careCoachAnnualLimit: 240 });
    expect(sectionSummary("주간활동", form)).toEqual(["100h", "확장형 20h"]);
    expect(sectionSummary("시니어", form)).toEqual(["12회"]);
    expect(sectionSummary("돌봄코치", form)).toEqual(["59h", "연간 240h"]);
    expect(sectionSummary("일용근로", form)).toEqual(["한도 없음"]);
  });

  it("이용 시간대 — 지정 안 함(언제든)과 빈 객체(모든 요일 불가)를 구분한다", () => {
    expect(sectionSummary(AVAILABILITY_SECTION, fields())).toEqual(["언제든 가능 (지정 안 함)"]);
    expect(sectionSummary(AVAILABILITY_SECTION, { ...fields(), availableWindows: {} })).toEqual(["모든 요일 불가"]);
    const form = fields({
      availableWindows: { 1: [{ startTime: "09:00", endTime: "18:00" }], 3: [{ startTime: "09:00", endTime: "12:00" }, { startTime: "14:00", endTime: "18:00" }] },
      defaultSessionHours: 3,
    });
    expect(sectionSummary(AVAILABILITY_SECTION, form)).toEqual(["월 09:00–18:00", "수 09:00–12:00, 14:00–18:00", "1회 3h"]);
  });
});

describe("sectionOfErrorKey · sectionsWithErrors", () => {
  it("검증 오류 키마다 그 칸이 있는 줄", () => {
    expect(sectionOfErrorKey("voucher-metro")).toBe("활동지원");
    expect(sectionOfErrorKey("carryoverStartYear")).toBe("활동지원");
    expect(sectionOfErrorKey("holidayExtra")).toBe("활동지원");
    expect(sectionOfErrorKey("dayActivityExtended")).toBe("주간활동");
    expect(sectionOfErrorKey("careCoachAnnual")).toBe("돌봄코치");
    expect(sectionOfErrorKey("limit-방문요양")).toBe("장기요양");
    expect(sectionOfErrorKey("limit-시니어")).toBe("시니어");
    expect(sectionOfErrorKey("availableWindows")).toBe(AVAILABILITY_SECTION);
    expect(sectionOfErrorKey("모르는 키")).toBeUndefined();
  });

  it("같은 줄은 한 번만", () => {
    expect(sectionsWithErrors({ "voucher-national": "x", initialCarryover: "x", defaultSessionHours: "x" })).toEqual(["활동지원", AVAILABILITY_SECTION]);
  });
});

describe("changedSections", () => {
  it("저장 값과 다른 줄만, 화면 순서로", () => {
    const saved = fields({ team: "1팀", serviceLimits: { 시니어: 12 } });
    const form: ClientEditorFields = {
      ...saved,
      assigneeIds: ["w1"],
      defaultSessionHours: "2",
      limits: { ...saved.limits, 시니어: "10" },
    };
    expect(changedSections(saved, saved)).toEqual([]);
    expect(changedSections(form, saved)).toEqual([ASSIGNEE_SECTION, "시니어", AVAILABILITY_SECTION]);
    expect(changedSections({ ...saved, team: "2팀" }, saved)).toEqual([TEAM_SECTION]);
  });
});
