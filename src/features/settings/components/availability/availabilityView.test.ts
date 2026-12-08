// src/features/settings/components/availability/availabilityView.test.ts
import { describe, expect, it } from "vitest";
import type { Worker } from "@/types";
import { blockKey, blockTimeLabel, dayLabel, sortBlocks, unavailableDateCount } from "@/domain/availability/unavailableBlocks";
import {
  buildDateEntries,
  buildOverviewRows,
  cellLabel,
  hasTemplateBlock,
  toggleTemplateBlock,
  withBlockReason,
  withoutBlock,
} from "./availabilityView";

const worker = (id: string, name: string): Worker => ({
  id, name, role: "worker", roles: ["worker"], isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
});
const KIM = worker("w1", "김가순");
const LEE = worker("w2", "이나래");
const PARK = worker("w3", "박다온");

const FULL = { date: "2026-03-12" };
const AFTERNOON = { date: "2026-03-12", startTime: "14:00", endTime: "18:00", reason: "병원" };
const MORNING = { date: "2026-03-05", startTime: "09:30", endTime: "12:00" };

describe("표시 이름표", () => {
  it("'불가 N일'은 블록 수가 아니라 날짜 수다", () => {
    expect(unavailableDateCount([FULL, AFTERNOON, MORNING])).toBe(2);
    expect(unavailableDateCount([])).toBe(0);
  });

  it("시간은 종일 또는 구간, 칸에는 짧게 — 같은 날 여러 건이면 +N, 사유는 싣지 않는다", () => {
    expect(blockTimeLabel(FULL)).toBe("종일");
    expect(blockTimeLabel(AFTERNOON)).toBe("14:00–18:00");
    expect(cellLabel([AFTERNOON])).toBe("14–18");
    expect(cellLabel([MORNING])).toBe("9:30–12");
    expect(cellLabel([AFTERNOON, FULL])).toBe("종일 +1");
    expect(cellLabel([])).toBe("");
  });

  it("날짜는 '12일(목)'", () => {
    expect(dayLabel("2026-03-12")).toBe("12일(목)");
    expect(dayLabel("2026-03-01")).toBe("1일(일)");
  });

  it("정렬은 날짜순, 같은 날은 종일이 먼저", () => {
    expect(sortBlocks([AFTERNOON, MORNING, FULL])).toEqual([MORNING, FULL, AFTERNOON]);
  });
});

describe("이달 한눈에", () => {
  const byWorker = {
    w1: [AFTERNOON, FULL],
    w2: [MORNING],
    w3: [],
    gone: [{ date: "2026-03-20", reason: "개인사정" }],
  };

  it("행은 그 달 근무 불가가 있는 인력만, 이름순 — 목록에 없는 키는 그리지 않는다", () => {
    const rows = buildOverviewRows(byWorker, [PARK, LEE, KIM]);
    expect(rows.map((row) => row.worker.id)).toEqual(["w1", "w2"]);
    expect(rows[0].dateCount).toBe(1);
    expect(rows[0].byDate.get("2026-03-12")).toEqual([FULL, AFTERNOON]);
    expect([...rows[1].byDate.keys()]).toEqual(["2026-03-05"]);
  });

  it("모바일 날짜별 목록 — 근무 불가가 있는 날만 날짜순, 그날 안에서는 이름·시각순", () => {
    expect(buildDateEntries(byWorker, [KIM, LEE]).map(({ date, items }) => [
      date, items.map(({ worker: w, block }) => `${w.name} ${blockTimeLabel(block)}`),
    ])).toEqual([
      ["2026-03-05", ["이나래 09:30–12:00"]],
      ["2026-03-12", ["김가순 종일", "김가순 14:00–18:00"]],
    ]);
  });
});

describe("날짜 칸 토글과 한 건 고치기", () => {
  it("틀과 같은 자리가 없으면 틀대로 넣고(사유 앞뒤 공백 떼기), 있으면 사유와 무관하게 지운다", () => {
    const template = { startTime: "14:00", endTime: "18:00", reason: " 교육 " };
    const added = toggleTemplateBlock([FULL], "2026-03-05", template);
    expect(added).toEqual([{ date: "2026-03-05", startTime: "14:00", endTime: "18:00", reason: "교육" }, FULL]);
    expect(hasTemplateBlock(added, "2026-03-05", template)).toBe(true);
    // 같은 날 종일 블록이 있어도 시간 구간 틀은 다른 자리다.
    expect(hasTemplateBlock([FULL], "2026-03-12", template)).toBe(false);
    expect(toggleTemplateBlock([FULL, AFTERNOON], "2026-03-12", { ...template, reason: "다른 사유" })).toEqual([FULL]);
  });

  it("사유 칸이 비면 사유 없는 종일 불가를 넣는다", () => {
    expect(toggleTemplateBlock([], "2026-03-20", { reason: "  " })).toEqual([{ date: "2026-03-20" }]);
    expect(toggleTemplateBlock([{ date: "2026-03-20", reason: "병원" }], "2026-03-20", { reason: "" })).toEqual([]);
  });

  it("한 건의 사유만 바꾸거나 빼고, 한 건만 지운다", () => {
    const blocks = [FULL, AFTERNOON];
    expect(withBlockReason(blocks, blockKey(FULL), " 휴가 ")).toEqual([{ ...FULL, reason: "휴가" }, AFTERNOON]);
    expect(withBlockReason(blocks, blockKey(AFTERNOON), "")).toEqual([FULL, { date: "2026-03-12", startTime: "14:00", endTime: "18:00" }]);
    expect(withoutBlock(blocks, blockKey(AFTERNOON))).toEqual([FULL]);
  });
});
