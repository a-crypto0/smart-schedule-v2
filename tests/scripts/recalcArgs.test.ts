// tests/scripts/recalcArgs.test.ts
// 재계산 스크립트의 날짜 범위·서비스 인자(설계 E32 스크립트 몫). 서비스 판정 자체는 `src/domain/schedule/scheduleRecalcPlan.test.ts`.
import { describe, expect, it } from "vitest";
import { RECALC_SERVICES } from "@/domain/schedule/scheduleRecalcPlan";
import { parseRecalcArgs } from "../../scripts/lib/recalcArgs";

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
