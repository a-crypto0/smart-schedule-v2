// tests/scripts/scheduleRecalcPlan.test.ts
// 재계산 스크립트의 계획(설계 E32 스크립트 몫·E41) — 날짜 범위·서비스 인자, 범위 밖 캡 형제, 분할 여부는 대상자에서, 멱등.
// 끝의 무작위 대조는 '범위를 좁혀 읽고 고친 결과 = 전 기간을 읽고 고친 결과'를 본다(읽는 여유·캡 그룹·낡은 사본).
import { describe, expect, it } from "vitest";
import { shiftDate } from "@/domain/shared/dateHelpers";
import { typeAUnitGroupKeys } from "@/domain/schedule/typeABonusAllocation";
import { isTypeABonusService } from "@/domain/service/serviceRegistry";
import {
  holidayReadRange,
  isInRecalcRange,
  parseRecalcArgs,
  planScheduleRecalc,
  RECALC_SERVICES,
  scheduleReadRange,
  type RecalcScheduleRow,
  type RecalcUpdate,
} from "../../scripts/lib/scheduleRecalcPlan";

function row(overrides: Partial<RecalcScheduleRow> & Pick<RecalcScheduleRow, "id">): RecalcScheduleRow {
  return {
    clientId: "c1",
    workerId: "w1",
    date: "2026-12-02",
    startTime: "09:00",
    endTime: "13:00",
    isOvernightEnd: false,
    service: "돌봄코치",
    hours: 3.5,
    bonusHours: 0,
    storedSplit: false,
    ...overrides,
  };
}

/** 계획을 문서에 적용한 모습 — 다시 계획하면 빈 목록이어야 한다(멱등). */
function apply(rows: RecalcScheduleRow[], plan: RecalcUpdate[]): RecalcScheduleRow[] {
  const byId = new Map(plan.map((update) => [update.row.id, update.after]));
  return rows.map((current) => {
    const after = byId.get(current.id);
    if (!after) return current;
    return {
      ...current,
      ...(typeof after.hours === "number" && { hours: after.hours }),
      ...("bonusHours" in after && { bonusHours: typeof after.bonusHours === "number" ? after.bonusHours : 0 }),
      ...("splitBonusAtMidnight" in after && { storedSplit: after.splitBonusAtMidnight === true }),
    };
  });
}

const none = new Set<string>();

describe("RECALC_SERVICES", () => {
  it("저장값이 계산 규칙에 달린 서비스 6개 — 휴게·가산이 없는 주간활동·데이케어·시니어는 빠진다", () => {
    expect(RECALC_SERVICES).toEqual(["활동지원", "방문요양", "방문목욕", "돌봄코치", "일용근로", "자부담"]);
  });
});

describe("parseRecalcArgs", () => {
  it("인자가 없으면 전 기간·6개 서비스", () => {
    expect(parseRecalcArgs(["node", "script", "--yes"])).toEqual({ range: {}, services: [...RECALC_SERVICES] });
  });

  it("'='를 빼고 띄어 쓰거나 --service(단수)로 적으면 멈춘다 — 조용히 넘기면 전 기간·전 서비스로 넓어진다", () => {
    expect(() => parseRecalcArgs(["--from", "2026-12-01"])).toThrow(/'='로 붙여 적습니다/);
    expect(() => parseRecalcArgs(["--to"])).toThrow(/'='로 붙여 적습니다/);
    expect(() => parseRecalcArgs(["--services", "돌봄코치"])).toThrow(/'='로 붙여 적습니다/);
    expect(() => parseRecalcArgs(["--service=돌봄코치"])).toThrow(/'='로 붙여 적습니다/);
    expect(parseRecalcArgs(["--dry-run", "--yes", "--from=2026-12-01"]).range).toEqual({ from: "2026-12-01" });
  });

  it("--from·--to는 그 날짜에 걸친 근무(양 끝 포함), 한쪽만 줘도 된다", () => {
    expect(parseRecalcArgs(["--from=2026-12-01"]).range).toEqual({ from: "2026-12-01" });
    expect(parseRecalcArgs(["--from=2026-12-01", "--to=2026-12-31"]).range).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(parseRecalcArgs(["--to=2026-12-31"]).range).toEqual({ to: "2026-12-31" });
  });

  it("없는 날짜·형식 오류·from > to는 멈춘다", () => {
    expect(() => parseRecalcArgs(["--from=2026-02-30"])).toThrow(/YYYY-MM-DD/);
    expect(() => parseRecalcArgs(["--from=2026-12-1"])).toThrow(/YYYY-MM-DD/);
    expect(() => parseRecalcArgs(["--from=2026-12-31", "--to=2026-12-01"])).toThrow(/늦습니다/);
  });

  it("--services는 능력표 순서로 맞추고, 모르는 서비스·빈 값은 멈춘다", () => {
    expect(parseRecalcArgs(["--services=일용근로,돌봄코치"]).services).toEqual(["돌봄코치", "일용근로"]);
    expect(parseRecalcArgs(["--services=자부담, 활동지원"]).services).toEqual(["활동지원", "자부담"]);
    expect(() => parseRecalcArgs(["--services=시니어"])).toThrow(/다시 계산할 수 없는 서비스 시니어/);
    expect(() => parseRecalcArgs(["--services="])).toThrow(/비어 있습니다/);
  });

  it("활동지원·자부담은 일 4h 캡을 나눠 가져 하나만 고르면 멈춘다", () => {
    expect(() => parseRecalcArgs(["--services=활동지원,돌봄코치"])).toThrow(/함께 넣거나 함께 뺍니다/);
    expect(() => parseRecalcArgs(["--services=자부담"])).toThrow(/함께 넣거나 함께 뺍니다/);
  });
});

describe("고칠 범위와 읽는 범위", () => {
  it("고칠 근무는 그 날짜에 걸친 것 — 시작일이 범위 안이거나 from 전날 밤 시작해 넘어온 자정 넘김 근무", () => {
    const range = { from: "2026-12-25", to: "2026-12-25" };
    expect(isInRecalcRange({ date: "2026-12-25", isOvernightEnd: true }, range)).toBe(true);
    expect(isInRecalcRange({ date: "2026-12-24", isOvernightEnd: true }, range)).toBe(true);
    expect(isInRecalcRange({ date: "2026-12-24", isOvernightEnd: false }, range)).toBe(false);
    expect(isInRecalcRange({ date: "2026-12-23", isOvernightEnd: true }, range)).toBe(false);
    expect(isInRecalcRange({ date: "2026-12-26", isOvernightEnd: false }, range)).toBe(false);
    expect(isInRecalcRange({ date: "2020-01-01", isOvernightEnd: false }, {})).toBe(true);
  });

  it("근무는 앞으로 3일(전날 밤 근무 + 캡 여유 2일)·뒤로 2일을 더 읽고, 공휴일은 그 끝의 익일까지 읽는다", () => {
    expect(scheduleReadRange({ from: "2026-12-01", to: "2026-12-31" })).toEqual({ from: "2026-11-28", to: "2027-01-02" });
    expect(holidayReadRange({ from: "2026-12-01", to: "2026-12-31" })).toEqual({ from: "2026-11-28", to: "2027-01-03" });
    expect(scheduleReadRange({ from: "2026-12-01" })).toEqual({ from: "2026-11-28" });
    expect(holidayReadRange({})).toEqual({});
  });
});

describe("planScheduleRecalc — 근로기준법 가산·휴게 서비스", () => {
  it("휴게 새 규칙 — 12-01 이후 시작한 돌봄코치·일용근로 4시간은 실근무 4h, 11-30은 그대로 3.5h", () => {
    const rows = [
      row({ id: "nov", date: "2026-11-30" }),
      row({ id: "dec", date: "2026-12-01" }),
      row({ id: "daily", date: "2026-12-15", service: "일용근로" }),
      row({ id: "long", date: "2026-12-01", startTime: "08:00", endTime: "16:30", hours: 7.5 }),
    ];
    const plan = planScheduleRecalc(rows, { splitClientIds: none, holidaySet: none });
    expect(plan.map(({ row: target, after, message }) => [target.id, after, message])).toEqual([
      ["dec", { hours: 4 }, "hours 3.5 → 4"],
      ["daily", { hours: 4 }, "hours 3.5 → 4"],
    ]);
    expect(planScheduleRecalc(apply(rows, plan), { splitClientIds: none, holidaySet: none })).toEqual([]);
  });

  it("방문요양·방문목욕도 다시 계산한다 — 일요일 가산 0.3", () => {
    // 2026-12-06은 일요일이다.
    const rows = [
      row({ id: "care", service: "방문요양", date: "2026-12-06", hours: 4 }),
      row({ id: "bath", service: "방문목욕", date: "2026-12-06", startTime: "10:00", endTime: "11:00", hours: 1, bonusHours: 0.5 }),
    ];
    const plan = planScheduleRecalc(rows, { splitClientIds: none, holidaySet: none });
    expect(plan.map(({ row: target, after }) => [target.id, after])).toEqual([
      ["care", { bonusHours: 1.2 }],
      ["bath", { bonusHours: 0.3 }],
    ]);
  });

  it("가산이 0이 되면 필드를 지운다(null), 범위 밖 근무는 값이 낡았어도 고치지 않는다", () => {
    const rows = [
      row({ id: "in", date: "2026-12-02", hours: 4, bonusHours: 2 }),
      row({ id: "before", date: "2026-11-25", hours: 9 }),
      row({ id: "after", date: "2027-01-05", hours: 9 }),
    ];
    const plan = planScheduleRecalc(rows, { splitClientIds: none, holidaySet: none, range: { from: "2026-12-01", to: "2026-12-31" } });
    expect(plan.map(({ row: target, after }) => [target.id, after])).toEqual([["in", { bonusHours: null }]]);
  });

  it("공휴일 하루를 고치면 전날 밤 시작해 그날로 넘어온 근무도 고친다 — 12-25가 공휴일이 된 12-24 밤 근무", () => {
    const rows = [
      row({ id: "eve", date: "2026-12-24", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, hours: 7.5, bonusHours: 4 }),
      row({ id: "dayBefore", date: "2026-12-24", startTime: "09:00", endTime: "13:00", hours: 4, bonusHours: 9 }),
    ];
    const plan = planScheduleRecalc(rows, { splitClientIds: none, holidaySet: new Set(["2026-12-25"]), range: { from: "2026-12-25", to: "2026-12-25" } });
    expect(plan.map(({ row: target }) => target.id)).toEqual(["eve"]);
    expect(plan[0].after.bonusHours).toBeGreaterThan(4);
  });

  it("근로기준법 가산 서비스에는 자정 분할 사본을 고치지 않는다", () => {
    const rows = [row({ id: "coach", hours: 4, date: "2026-12-02", storedSplit: true })];
    expect(planScheduleRecalc(rows, { splitClientIds: none, holidaySet: none })).toEqual([]);
  });
});

describe("planScheduleRecalc — 활동지원·자부담 일 4h 캡", () => {
  const typeA = (overrides: Partial<RecalcScheduleRow> & Pick<RecalcScheduleRow, "id">) =>
    row({ service: "활동지원", hours: 0, ...overrides });

  it("범위 안 근무와 캡 그룹을 함께 쓰는 범위 밖 근무도 고친다(자정 분할 — 11-30 밤 근무의 12-01 몫)", () => {
    // 12-01은 공휴일. A(11-30 22:00~06:00, 분할) = 11-30 야간 1h + 12-01 공휴일 6h×0.5 = 3h, B(12-01 08~16) = 4h.
    // 12-01 그룹 캡 4h는 먼저 시작한 A의 3h → B 1h. A = 1 + 3 = 4h.
    const rows = [
      typeA({ id: "A", date: "2026-11-30", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, bonusHours: 1, storedSplit: true }),
      typeA({ id: "B", date: "2026-12-01", startTime: "08:00", endTime: "16:00", bonusHours: 4, storedSplit: true }),
      typeA({ id: "far", date: "2026-11-29", startTime: "22:00", endTime: "23:00", bonusHours: 3, storedSplit: true }),
    ];
    const context = { splitClientIds: new Set(["c1"]), holidaySet: new Set(["2026-12-01"]), range: { from: "2026-12-01" } };
    const plan = planScheduleRecalc(rows, context);
    expect(plan.map(({ row: target, after }) => [target.id, after])).toEqual([
      ["A", { bonusHours: 4 }],
      ["B", { bonusHours: 1 }],
    ]);
    expect(planScheduleRecalc(apply(rows, plan), context)).toEqual([]);
  });

  it("분할 여부는 대상자에서 읽는다 — 근무 사본이 켜져 있어도 대상자가 꺼져 있으면 시작일 한 덩어리로 배분하고 사본을 지운다", () => {
    const rows = [
      typeA({ id: "night", date: "2026-11-30", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, bonusHours: 4, storedSplit: true }),
    ];
    const plan = planScheduleRecalc(rows, { splitClientIds: none, holidaySet: new Set(["2026-12-01"]) });
    // 분할하지 않으면 1h + 3h = 4h가 11-30 한 그룹 — 캡 4h 안이라 가산은 그대로, 사본만 지운다.
    expect(plan.map(({ row: target, after, message }) => [target.id, after, message])).toEqual([
      ["night", { splitBonusAtMidnight: null }, "split true → false"],
    ]);
  });

  it("범위 안 그룹에 낡은 사본으로 걸린 범위 밖 근무도 사본을 지운다 — 남기면 다음 저장이 그 사본으로 형제를 모아 몫이 되돌아간다", () => {
    // c1은 분할을 껐는데 X(11-29 밤)에 사본이 남아 11-30 그룹에 걸린다. Y(11-30 밤)는 from(12-01) 전날 밤 근무라 고칠 대상이다.
    const rows = [
      typeA({ id: "X", clientId: "c1", date: "2026-11-29", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, bonusHours: 0, storedSplit: true }),
      typeA({ id: "Y", clientId: "c2", date: "2026-11-30", startTime: "20:00", endTime: "02:00", isOvernightEnd: true, bonusHours: 0 }),
    ];
    const context = { splitClientIds: none, holidaySet: none, range: { from: "2026-12-01" } };
    const plan = planScheduleRecalc(rows, context);
    expect(plan.map(({ row: target, after }) => [target.id, after.splitBonusAtMidnight])).toContainEqual(["X", null]);
    expect(planScheduleRecalc(apply(rows, plan), context)).toEqual([]);
  });

  it("대상자가 분할을 켰는데 사본이 없으면 사본을 만든다(true)", () => {
    const rows = [typeA({ id: "day", bonusHours: 0 })];
    const plan = planScheduleRecalc(rows, { splitClientIds: new Set(["c1"]), holidaySet: none });
    expect(plan.map(({ after }) => after)).toEqual([{ splitBonusAtMidnight: true }]);
  });

  it("공백 근무는 캡을 나누지 않고 자기 가산을 쓴다", () => {
    const rows = [
      typeA({ id: "vacant", workerId: "vacant", date: "2026-12-06", startTime: "09:00", endTime: "19:00", bonusHours: 0 }),
      typeA({ id: "w1", date: "2026-12-06", startTime: "09:00", endTime: "19:00", bonusHours: 4 }),
    ];
    const plan = planScheduleRecalc(rows, { splitClientIds: none, holidaySet: none });
    expect(plan.map(({ row: target, after }) => [target.id, after])).toEqual([["vacant", { bonusHours: 4 }]]);
  });

  it("활동지원·자부담의 hours는 고치지 않는다", () => {
    const rows = [typeA({ id: "a", hours: 99 })];
    expect(planScheduleRecalc(rows, { splitClientIds: none, holidaySet: none })).toEqual([]);
  });
});

/** 시드를 주는 의사 난수 — 실패하면 같은 시드로 다시 돌려 본다. */
function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("planScheduleRecalc — 범위를 좁혀도 전 기간과 같은 값(무작위 대조)", () => {
  const BASE = "2026-11-20";
  const time = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

  function randomCase(seed: number) {
    const random = mulberry32(seed);
    const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)];
    // 근무자 둘에 몰아 자정 넘김을 자주 — 캡 그룹이 이웃 날로 이어지는 사슬이 자주 생겨야 읽는 여유가 모자랄 때 드러난다.
    const rows = Array.from({ length: 60 }, (_, index): RecalcScheduleRow => {
      const start = (28 + Math.floor(random() * 20)) * 30;
      const end = start + (2 + Math.floor(random() * 24)) * 30;
      return {
        id: `r${index}`,
        clientId: pick(["c1", "c2", "c3"]),
        workerId: pick(["w1", "w1", "w2", "vacant"]),
        date: shiftDate(BASE, Math.floor(random() * 14)),
        startTime: time(start),
        endTime: time(end % 1440),
        isOvernightEnd: end >= 1440,
        service: pick(["활동지원", "자부담", "활동지원", "자부담", "돌봄코치", "방문요양"]),
        hours: pick([0, 3.5, 4]),
        bonusHours: pick([0, 1, 4]),
        storedSplit: random() < 0.5,
      };
    });
    const splitClientIds = new Set(["c1", "c2", "c3"].filter(() => random() < 0.7));
    const holidaySet = new Set(Array.from({ length: 16 }, (_, offset) => shiftDate(BASE, offset)).filter(() => random() < 0.4));
    const from = random() < 0.15 ? undefined : shiftDate(BASE, 4 + Math.floor(random() * 4));
    const to = random() < 0.15 ? undefined : shiftDate(from ?? shiftDate(BASE, 4), Math.floor(random() * 3));
    return { rows, context: { splitClientIds, holidaySet }, range: { ...(from && { from }), ...(to && { to }) } };
  }

  /** 캡 그룹 키 — 대상자 설정과 근무에 남은 사본 둘 다. */
  const keysOf = (target: RecalcScheduleRow, splitClientIds: ReadonlySet<string>) => [
    ...typeAUnitGroupKeys({ ...target, splitBonusAtMidnight: splitClientIds.has(target.clientId) }),
    ...typeAUnitGroupKeys({ ...target, splitBonusAtMidnight: target.storedSplit }),
  ];

  it("400개 무작위 경우 — 좁힌 계획 = 전 기간 계획의 그 근무 몫, 범위 안 근무는 빠짐없이, 고친 뒤 범위 안 그룹에 낡은 근무가 없다", () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const { rows, context, range } = randomCase(seed);
      const read = scheduleReadRange(range);
      const readRows = rows.filter((target) => (!read.from || target.date >= read.from) && (!read.to || target.date <= read.to));
      const full = new Map(planScheduleRecalc(rows, context).map((update) => [update.row.id, update.after]));
      const ranged = planScheduleRecalc(readRows, { ...context, range });

      for (const update of ranged) expect(update.after, `seed ${seed} · ${update.row.id}`).toEqual(full.get(update.row.id));
      const rangedIds = new Set(ranged.map((update) => update.row.id));
      for (const target of rows) {
        if (isInRecalcRange(target, range) && full.has(target.id)) expect(rangedIds.has(target.id), `seed ${seed} · ${target.id}`).toBe(true);
      }

      const after = apply(rows, ranged);
      const touched = new Set(after
        .filter((target) => isTypeABonusService(target.service) && target.workerId !== "vacant" && isInRecalcRange(target, range))
        .flatMap((target) => keysOf(target, context.splitClientIds)));
      for (const stale of planScheduleRecalc(after, context)) {
        expect(isInRecalcRange(stale.row, range), `seed ${seed} · ${stale.row.id} 범위 안이 낡음`).toBe(false);
        if (!isTypeABonusService(stale.row.service) || stale.row.workerId === "vacant") continue;
        const current = after.find((target) => target.id === stale.row.id)!;
        expect(keysOf(current, context.splitClientIds).some((key) => touched.has(key)), `seed ${seed} · ${stale.row.id} 그룹이 낡음`).toBe(false);
      }
    }
  });
});
