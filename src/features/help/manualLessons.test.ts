// src/features/help/manualLessons.test.ts
// 설명서 내용의 약속 — 역할별로 보이는 연습, 그리고 "따라 하기"가 보내는 주소가 실제 화면인지.
import { describe, expect, it } from "vitest";
import { lessonsFor, MANUAL_LESSONS } from "@/features/help/manualLessons";
import { isKnownSettingsTab } from "@/features/settings/navigation";

const none = { manager: false, admin: false, worker: false, coach: false };

describe("lessonsFor", () => {
  it("지원인력은 보는 연습만 — 근무를 바꾸는 연습은 없다", () => {
    expect(lessonsFor({ ...none, worker: true }).map((lesson) => lesson.id)).toEqual(["basics", "read-schedule", "my-month"]);
  });

  it("사회복지사는 연습장 연습까지, 정산 둘러보기는 관리자만", () => {
    const staff = lessonsFor({ ...none, manager: true }).map((lesson) => lesson.id);
    expect(staff).toContain("practice-add");
    expect(staff).not.toContain("admin-tour");
    expect(lessonsFor({ ...none, manager: true, admin: true }).map((lesson) => lesson.id)).toContain("admin-tour");
  });

  it("겸직이면 두 역할의 연습을 모두 본다", () => {
    const ids = lessonsFor({ ...none, worker: true, coach: true }).map((lesson) => lesson.id);
    expect(ids).toEqual(expect.arrayContaining(["my-month", "coach-roster-read"]));
  });
});

describe("MANUAL_LESSONS", () => {
  it("단계가 보내는 주소는 실제 화면이다", () => {
    for (const step of MANUAL_LESSONS.flatMap((lesson) => lesson.steps)) {
      if (!step.href) continue;
      const path = step.href.split("?")[0];
      const settings = path.match(/^\/settings\/(.+)$/);
      if (settings) expect(isKnownSettingsTab(settings[1])).toBe(true);
      else expect(["/dashboard", "/calendar"]).toContain(path);
    }
  });

  it("근무를 바꾸는 연습은 모두 시나리오(연습장) 안에서 한다", () => {
    for (const lesson of MANUAL_LESSONS.filter((candidate) => candidate.id.startsWith("practice-"))) {
      expect(lesson.desktopOnly).toBe(true);
      expect(lesson.steps.some((step) => step.text.includes("시나리오"))).toBe(true);
      expect(lesson.steps.at(-1)?.text).toContain("편집 종료");
    }
  });

  it("연습 id는 겹치지 않는다(체크 기록의 열쇠)", () => {
    const ids = MANUAL_LESSONS.map((lesson) => lesson.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
