// src/features/calendar/calendarLaunch.test.ts
import { describe, expect, it } from "vitest";
import { calendarHref, parseCalendarLaunch } from "@/features/calendar/calendarLaunch";

describe("parseCalendarLaunch", () => {
  it("대상자·날짜·열 창을 읽는다", () => {
    expect(parseCalendarLaunch({ clients: "c1,c2", date: "2026-10-21", open: "add" })).toEqual({
      clients: ["c1", "c2"], date: "2026-10-21", scenarioId: undefined, action: "add",
    });
  });

  it("모르는 창 이름과 형식이 틀린 날짜는 버린다", () => {
    const launch = parseCalendarLaunch({ open: "delete-all", date: "21/10/2026" });
    expect(launch.action).toBeUndefined();
    expect(launch.date).toBeUndefined();
  });

  it("값이 여러 번 오면 첫 값을 쓴다", () => {
    expect(parseCalendarLaunch({ open: ["summary", "add"], clients: ["c1", "c9"] })).toMatchObject({ action: "summary", clients: ["c1"] });
  });

  it("빈 주소는 아무것도 열지 않는다", () => {
    expect(parseCalendarLaunch({})).toEqual({ clients: [], date: undefined, scenarioId: undefined, action: undefined });
  });
});

describe("calendarHref", () => {
  it("만든 주소를 다시 읽으면 같은 값이다", () => {
    const href = calendarHref({ clients: ["c1", "c2"], action: "summary" });
    expect(href).toBe("/calendar?clients=c1,c2&open=summary");
    const params = Object.fromEntries(new URLSearchParams(href.split("?")[1]));
    expect(parseCalendarLaunch(params)).toMatchObject({ clients: ["c1", "c2"], action: "summary" });
  });

  it("아무것도 없으면 근무표 첫 화면", () => {
    expect(calendarHref()).toBe("/calendar");
  });
});
