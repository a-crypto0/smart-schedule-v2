// src/domain/availability/parseSchema.test.ts
// 모델 출력은 못 믿는다는 전제로 쓴 검증기의 계약. 네트워크 없이 fixture로만 돈다.
import { describe, expect, it } from "vitest";
import type { DateSpec } from "@/domain/availability/relativeDate";
import { MAX_UNAVAILABLE_REASON_LENGTH } from "@/domain/availability/availability";
import {
  resolveEntry,
  validateParseResult,
  withReviewedReason,
  type ParsedEntry,
} from "@/domain/availability/parseSchema";

const KNOWN = new Set(["w1", "w2"]);
const Y = 2026;
const M = 9; // 2026-09-01은 화요일

function entry(over: Partial<ParsedEntry> = {}): ParsedEntry {
  return {
    workerId: "w1",
    workerLabel: "김OO",
    dates: [{ kind: "day", day: 15 }],
    sourceText: "15일 병원이라 안 됩니다",
    ...over,
  };
}

describe("validateParseResult — 이름", () => {
  it("명단에 있는 id는 그대로 둔다", () => {
    const result = validateParseResult({ entries: [entry()] }, KNOWN);
    expect(result.entries[0].workerId).toBe("w1");
  });

  // 조용히 찍으면 남의 근무가 빠진다. 모르면 사람이 고르게 한다.
  it("명단에 없는 id는 거부가 아니라 null로 낮춘다 — 항목은 살린다", () => {
    const result = validateParseResult({ entries: [entry({ workerId: "없는사람" })] }, KNOWN);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].workerId).toBeNull();
    expect(result.entries[0].workerLabel).toBe("김OO");
  });

  it("모델이 null을 준 경우도 그대로 통과시킨다", () => {
    const result = validateParseResult({ entries: [entry({ workerId: null })] }, KNOWN);
    expect(result.entries[0].workerId).toBeNull();
  });
});

describe("validateParseResult — 날짜·시간", () => {
  it("해석 불가한 날짜 표현만 든 항목은 버린다", () => {
    const result = validateParseResult({ entries: [entry({ dates: [{ kind: "언젠가" } as unknown as DateSpec] })] }, KNOWN);
    expect(result.entries).toHaveLength(0);
  });

  it("이상한 시각은 시간만 버리고 종일 불가로 낮춘다 — 날짜는 살린다", () => {
    const result = validateParseResult(
      { entries: [entry({ startTime: "18:00", endTime: "09:00" })] },
      KNOWN,
    );
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].startTime).toBeUndefined();
  });

  it("원문 문장이 없으면 버린다 — 사람이 검증할 수 없는 항목이다", () => {
    const result = validateParseResult(
      { entries: [{ ...entry(), sourceText: undefined }] },
      KNOWN,
    );
    expect(result.entries).toHaveLength(0);
  });

  it("출력 모양 자체가 틀리면 throw", () => {
    expect(() => validateParseResult(null, KNOWN)).toThrow("ai-parse-invalid-output");
    expect(() => validateParseResult({ entries: "없음" }, KNOWN)).toThrow("ai-parse-invalid-output");
  });
});

describe("resolveEntry — 표현을 실제 날짜로", () => {
  it("종일 불가", () => {
    const resolved = resolveEntry(entry(), Y, M);
    expect(resolved.resolvedDates).toEqual(["2026-09-15"]);
    expect(resolved.blocks).toEqual([{ date: "2026-09-15" }]);
  });

  it("시간대 불가", () => {
    const resolved = resolveEntry(
      entry({ startTime: "13:00", endTime: "15:00", polarity: "unavailable", reason: "병원" }),
      Y, M,
    );
    expect(resolved.blocks).toEqual([
      { date: "2026-09-15", startTime: "13:00", endTime: "15:00", reason: "병원" },
    ]);
  });

  // "오후만 가능"을 "오후 불가"로 뒤집으면 정반대 근무표가 나온다.
  it("availableOnly는 구간 밖을 불가로 뒤집는다", () => {
    const resolved = resolveEntry(
      entry({ startTime: "13:00", endTime: "18:00", polarity: "availableOnly" }),
      Y, M,
    );
    expect(resolved.blocks).toEqual([
      { date: "2026-09-15", startTime: "00:00", endTime: "13:00" },
      { date: "2026-09-15", startTime: "18:00", endTime: "24:00" },
    ]);
  });

  it("availableOnly가 하루 전체면 불가 블록이 없다", () => {
    const resolved = resolveEntry(
      entry({ startTime: "00:00", endTime: "24:00", polarity: "availableOnly" }),
      Y, M,
    );
    expect(resolved.blocks).toEqual([]);
  });

  it("셋째 주 화·목 같은 표현을 여러 날짜로 편다", () => {
    const resolved = resolveEntry(
      entry({
        dates: [
          { kind: "nthWeekday", nth: 3, weekday: 2 },
          { kind: "nthWeekday", nth: 3, weekday: 4 },
        ],
      }),
      Y, M,
    );
    expect(resolved.resolvedDates).toEqual(["2026-09-15", "2026-09-17"]);
    expect(resolved.blocks).toHaveLength(2);
  });

  it("그 달에 없는 표현은 해석 0건으로 남는다 — 화면이 실패로 보여준다", () => {
    const resolved = resolveEntry(entry({ dates: [{ kind: "day", day: 31 }] }), Y, M);
    expect(resolved.resolvedDates).toEqual([]);
    expect(resolved.blocks).toEqual([]);
  });
});

describe("사유 — 짧은 라벨만, 저장은 사람이 본 값만 (B5-010)", () => {
  it("짧은 사유는 앞뒤 공백을 떼고 받는다", () => {
    const result = validateParseResult({ entries: [entry({ reason: "  병원 " })] }, KNOWN);
    expect(result.entries[0].reason).toBe("병원");
  });

  it("긴 사유는 받지 않는다 — 자르지도 않는다(앞부분에 병명이 남을 수 있다)", () => {
    const long = "허리 디스크 수술 뒤 재활 치료로 병원에 다녀야 해서";
    expect(long.length).toBeGreaterThan(MAX_UNAVAILABLE_REASON_LENGTH);
    const result = validateParseResult({ entries: [entry({ reason: long })] }, KNOWN);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]).not.toHaveProperty("reason");
    // 시간이 이상해 종일로 낮추는 갈래도 같다
    const lowered = validateParseResult({ entries: [entry({ reason: long, startTime: "18:00", endTime: "09:00" })] }, KNOWN);
    expect(lowered.entries[0]).not.toHaveProperty("reason");
  });

  it("상한 길이까지는 받는다", () => {
    const edge = "가".repeat(MAX_UNAVAILABLE_REASON_LENGTH);
    expect(validateParseResult({ entries: [entry({ reason: edge })] }, KNOWN).entries[0].reason).toBe(edge);
  });

  it("검토 칸 값으로 사유를 바꾸고, 빈 칸이면 사유를 뺀다 — 날짜·시간은 그대로", () => {
    const blocks = [
      { date: "2026-09-15", reason: "허리 수술" },
      { date: "2026-09-16", startTime: "13:00", endTime: "15:00", reason: "허리 수술" },
    ];
    expect(withReviewedReason(blocks, " 병원 ")).toEqual([
      { date: "2026-09-15", reason: "병원" },
      { date: "2026-09-16", startTime: "13:00", endTime: "15:00", reason: "병원" },
    ]);
    expect(withReviewedReason(blocks, "  ")).toEqual([
      { date: "2026-09-15" },
      { date: "2026-09-16", startTime: "13:00", endTime: "15:00" },
    ]);
  });
});
