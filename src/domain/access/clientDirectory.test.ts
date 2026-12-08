// src/domain/access/clientDirectory.test.ts
import { describe, expect, it } from "vitest";
import {
  buildClientDirectoryEntries,
  clientDirectoryEntryOf,
  isCompleteClientDirectory,
  searchClientDirectory,
} from "@/domain/access/clientDirectory";

describe("clientDirectoryEntryOf / buildClientDirectoryEntries", () => {
  it("keeps only name and team — 금액·바우처·한도는 요약에 담기지 않는다", () => {
    // 주거코치가 받는 유일한 대상자 정보다. 여기 필드가 늘면 그대로 노출된다.
    const entry = clientDirectoryEntryOf({
      name: "김대상", team: "1팀", isActive: true,
      // 아래는 원본에만 있어야 하는 값들
      ...{ monthlyLimitHours: 180, careCoachAnnualAmount: 1_200_000, assignedStaffIds: ["staff-1"] },
    } as never);
    expect(entry).toEqual({ name: "김대상", team: "1팀" });
  });

  it("drops inactive clients so 비활성 대상자가 검색에 걸리지 않는다", () => {
    expect(clientDirectoryEntryOf({ name: "퇴소", isActive: false })).toBeNull();
    expect(clientDirectoryEntryOf(undefined)).toBeNull();
    expect(clientDirectoryEntryOf(null)).toBeNull();
    // isActive가 없는 레거시 문서도 넣지 않는다 — 넣는 쪽보다 빼는 쪽이 안전하다.
    expect(clientDirectoryEntryOf({ name: "레거시" })).toBeNull();
  });

  it("omits an empty team instead of storing an empty string", () => {
    expect(clientDirectoryEntryOf({ name: "무소속", team: "", isActive: true })).toEqual({ name: "무소속" });
  });

  it("builds the entries map from the full source list", () => {
    expect(buildClientDirectoryEntries([
      { id: "c1", name: "김대상", team: "1팀", isActive: true },
      { id: "c2", name: "퇴소", isActive: false },
      { id: "c3", name: "이대상", isActive: true },
    ])).toEqual({
      c1: { name: "김대상", team: "1팀" },
      c3: { name: "이대상" },
    });
  });
});

describe("isCompleteClientDirectory", () => {
  it("accepts only a full rebuild — 증분 갱신이 만든 조각은 채택하지 않는다", () => {
    // ⚠️ 증분 갱신은 merge라 문서가 없으면 만들어버린다. 표시가 없으면 조각이라는 뜻이고,
    //    조각을 채택하면 검색이 조용히 비어 주거코치가 대상자를 못 연다.
    expect(isCompleteClientDirectory({ complete: true, entries: {} })).toBe(true);
    expect(isCompleteClientDirectory({ entries: { c1: { name: "김대상" } } })).toBe(false);
    expect(isCompleteClientDirectory(undefined)).toBe(false);
  });
});

describe("searchClientDirectory", () => {
  const data = {
    complete: true,
    entries: {
      c1: { name: "김대상", team: "1팀" },
      c2: { name: "이대상" },
      c3: { name: "박수미", team: "2팀" },
    },
  };

  it("matches a substring, not a prefix — 성을 빼고 기억하는 경우가 흔하다", () => {
    expect(searchClientDirectory(data, "대상").map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(searchClientDirectory(data, "수미").map((c) => c.id)).toEqual(["c3"]);
  });

  it("자음만 입력하면 초성으로 찾는다 — 세 글자 이름은 부분일치로 잘 안 좁혀진다", () => {
    expect(searchClientDirectory(data, "ㄱㄷㅅ").map((c) => c.id)).toEqual(["c1"]);
    expect(searchClientDirectory(data, "ㅂㅅㅁ").map((c) => c.id)).toEqual(["c3"]);
    // 초성 접두사도 걸린다(성만 눌러도 후보가 뜬다).
    expect(searchClientDirectory(data, "ㅇ").map((c) => c.id)).toEqual(["c2"]);
  });

  it("초성이 안 맞으면 걸리지 않는다", () => {
    expect(searchClientDirectory(data, "ㅋㅋㅋ")).toEqual([]);
  });

  it("sorts by name in Korean order and carries the team through", () => {
    expect(searchClientDirectory(data, "대상")).toEqual([
      { id: "c1", name: "김대상", team: "1팀" },
      { id: "c2", name: "이대상" },
    ]);
  });

  it("never enumerates on an empty query — 빈 질의는 전체 열거다", () => {
    expect(searchClientDirectory(data, "")).toEqual([]);
    expect(searchClientDirectory(data, "   ")).toEqual([]);
  });

  it("caps the result count", () => {
    const many = { entries: Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [`c${i}`, { name: `대상${String(i).padStart(2, "0")}` }]),
    ) };
    expect(searchClientDirectory(many, "대상", 20)).toHaveLength(20);
  });

  it("returns nothing for a missing or malformed document instead of throwing", () => {
    expect(searchClientDirectory(undefined, "대상")).toEqual([]);
    expect(searchClientDirectory({ entries: "not-a-map" }, "대상")).toEqual([]);
    expect(searchClientDirectory({ entries: { c1: { team: "1팀" } } }, "대상")).toEqual([]);
  });
});
