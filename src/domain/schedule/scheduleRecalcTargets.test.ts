// src/domain/schedule/scheduleRecalcTargets.test.ts
// 공휴일·자정 분할을 바꾼 화면에서 부르는 '근무 다시 계산'의 대상(설계 E32 — D6-03) — 날짜 묶기, 지난 달 빼기, 대상자 한 명의 범위,
// 그리고 대상자를 고른 계획이 그 대상자 근무와 캡 그룹을 함께 쓰는 근무만 고치는지.
import { describe, expect, it } from "vitest";
import { planScheduleRecalc, scheduleReadRange, type RecalcScheduleRow } from "@/domain/schedule/scheduleRecalcPlan";
import {
  HOLIDAY_RECALC_SERVICES,
  recalcRangesForDates,
  splitSettledDates,
  SPLIT_RECALC_SERVICES,
  upcomingRecalcRange,
} from "@/domain/schedule/scheduleRecalcTargets";

describe("recalcRangesForDates", () => {
  it("읽는 범위가 겹치거나 맞닿는 날짜는 한 범위로, 떨어진 날짜는 따로 — 순서·중복과 무관", () => {
    expect(recalcRangesForDates(["2026-10-09", "2026-10-03", "2026-10-05", "2026-10-03", "2026-12-25"])).toEqual([
      { from: "2026-10-03", to: "2026-10-09" },
      { from: "2026-12-25", to: "2026-12-25" },
    ]);
  });

  it("묶은 범위끼리는 읽는 범위가 떨어져 있다 — 한 근무가 두 범위에 들지 않는다", () => {
    // 6일 차이는 읽는 범위(앞 3일·뒤 2일)가 맞닿아 묶고, 7일 차이부터 나눈다.
    expect(recalcRangesForDates(["2026-05-01", "2026-05-07"])).toEqual([{ from: "2026-05-01", to: "2026-05-07" }]);
    const ranges = recalcRangesForDates(["2026-05-01", "2026-05-08"]);
    expect(ranges).toEqual([{ from: "2026-05-01", to: "2026-05-01" }, { from: "2026-05-08", to: "2026-05-08" }]);
    expect(scheduleReadRange(ranges[0]).to! < scheduleReadRange(ranges[1]).from!).toBe(true);
  });
});

describe("splitSettledDates · upcomingRecalcRange", () => {
  it("이번 달 1일 앞의 날짜는 지난 달로 가른다", () => {
    expect(splitSettledDates(["2026-12-25", "2026-11-30", "2026-12-01", "2026-11-30"], "2026-12-14")).toEqual({
      current: ["2026-12-01", "2026-12-25"],
      past: ["2026-11-30"],
    });
  });

  it("대상자 한 명은 이번 달 1일부터 92일", () => {
    expect(upcomingRecalcRange("2026-12-14")).toEqual({ from: "2026-12-01", to: "2027-03-02" });
  });

  it("공휴일은 다시 계산할 수 있는 서비스 전부, 자정 분할은 활동지원·자부담만", () => {
    expect(SPLIT_RECALC_SERVICES).toEqual(["활동지원", "자부담"]);
    expect(HOLIDAY_RECALC_SERVICES).toEqual(expect.arrayContaining(["활동지원", "자부담", "돌봄코치", "일용근로"]));
  });
});

describe("planScheduleRecalc — 대상자를 고르면(clientId)", () => {
  const row = (id: string, over: Partial<RecalcScheduleRow>): RecalcScheduleRow => ({
    id, clientId: "c1", workerId: "w1", date: "2026-12-05", startTime: "09:00", endTime: "13:00",
    isOvernightEnd: false, service: "활동지원", hours: 4, bonusHours: 0, storedSplit: false, ...over,
  });
  // c1의 토요일 밤 근무(일요일로 넘어감)와, 같은 인력이 일요일 낮에 c2를 지원한 근무 — 자정 분할을 켜면 일요일 캡을 함께 쓴다.
  const base = [
    row("night", { startTime: "20:00", endTime: "08:00", isOvernightEnd: true, hours: 12 }),
    row("sunday", { clientId: "c2", date: "2026-12-06" }),
    row("far", { clientId: "c2", date: "2026-12-20" }),
    row("coach", { clientId: "c2", date: "2026-12-05", service: "돌봄코치", startTime: "14:00", endTime: "18:00", workerId: "w2" }),
  ];
  const holidaySet = new Set<string>();
  const range = { from: "2026-12-01", to: "2026-12-31" };
  // 분할 전 규칙으로 맞게 저장된 상태를 만든다.
  const settle = (rows: RecalcScheduleRow[]) => {
    const updates = new Map(planScheduleRecalc(rows, { splitClientIds: new Set(), holidaySet, range }).map((u) => [u.row.id, u.after]));
    return rows.map((r) => {
      const after = updates.get(r.id);
      if (!after) return r;
      return {
        ...r,
        ...(typeof after.hours === "number" && { hours: after.hours }),
        ...("bonusHours" in after && { bonusHours: typeof after.bonusHours === "number" ? after.bonusHours : 0 }),
      };
    });
  };

  it("그 대상자의 근무와 캡 그룹을 함께 쓰는 다른 대상자 근무만 고친다 — 다른 낡은 근무는 그대로", () => {
    const settled = settle(base);
    expect(planScheduleRecalc(settled, { splitClientIds: new Set(), holidaySet, range })).toEqual([]);
    // 다른 이유로 낡은 c2 근무 둘(12-20 활동지원·돌봄코치) — 대상자를 고르면 건드리지 않는다.
    const stale = settled.map((r) => (r.id === "far" ? { ...r, bonusHours: 3 } : r.id === "coach" ? { ...r, hours: 1 } : r));

    const targeted = planScheduleRecalc(stale, { splitClientIds: new Set(["c1"]), holidaySet, range, clientId: "c1" });
    expect(targeted.map((u) => u.row.id).sort()).toEqual(["night", "sunday"]);
    expect(targeted.find((u) => u.row.id === "night")?.after).toMatchObject({ splitBonusAtMidnight: true });

    const everyone = planScheduleRecalc(stale, { splitClientIds: new Set(["c1"]), holidaySet, range });
    expect(everyone.map((u) => u.row.id).sort()).toEqual(["coach", "far", "night", "sunday"]);
  });
});
