// src/domain/shared/personName.test.ts
// 사람 이름 도우미(설계 D3-04) — 현재 이름 → 사본 → '이름 없음', 바뀐 것이 없으면 원본 그대로(달력 메모이제이션), id로 폴백하지 않는다.
import { describe, expect, it } from "vitest";
import {
  UNNAMED_PERSON,
  buildPersonNameMap,
  resolvePersonName,
  withCurrentCoachNames,
  withCurrentWorkerNames,
} from "./personName";

const names = buildPersonNameMap([{ id: "w1", name: "김새이름" }, { id: "c1", name: "박코치" }]);

describe("buildPersonNameMap", () => {
  it("빈 이름·빈 항목은 넣지 않는다 — 사본으로 폴백하게", () => {
    const map = buildPersonNameMap([{ id: "a", name: "  " }, { id: "b", name: null }, null, undefined, { id: "c", name: " 이름 " }]);
    expect([...map.entries()]).toEqual([["c", "이름"]]);
  });
});

describe("resolvePersonName", () => {
  it("현재 이름이 먼저, 없으면 사본, 둘 다 없으면 '이름 없음' — id는 보이지 않는다", () => {
    expect(resolvePersonName("w1", "김옛이름", names)).toBe("김새이름");
    expect(resolvePersonName("gone", "김옛이름", names)).toBe("김옛이름");
    expect(resolvePersonName("gone", "", names)).toBe(UNNAMED_PERSON);
    expect(resolvePersonName(null, undefined, names)).toBe(UNNAMED_PERSON);
  });
});

describe("withCurrentWorkerNames", () => {
  it("현재 이름이 다른 항목만 새 객체로 바꾸고 나머지는 그대로 둔다", () => {
    const same = { id: "s2", workerId: "gone", workerName: "사용중지" };
    const items = [{ id: "s1", workerId: "w1", workerName: "김옛이름" }, same];
    const next = withCurrentWorkerNames(items, names);
    expect(next).not.toBe(items);
    expect(next[0]).toEqual({ id: "s1", workerId: "w1", workerName: "김새이름" });
    expect(next[1]).toBe(same);
  });

  it("바뀐 것이 없으면 원본 배열을 그대로 돌려준다(빈 맵 포함)", () => {
    const items = [{ id: "s1", workerId: "w1", workerName: "김새이름" }, { id: "s2", workerId: "vacant", workerName: "미배정" }];
    expect(withCurrentWorkerNames(items, names)).toBe(items);
    expect(withCurrentWorkerNames([{ workerId: "w1", workerName: "김옛이름" }], new Map())).toHaveLength(1);
    const unchanged = [{ workerId: "w1", workerName: "김옛이름" }];
    expect(withCurrentWorkerNames(unchanged, new Map())).toBe(unchanged);
  });

  it("id가 없거나 문자열이 아니면 건드리지 않는다", () => {
    const items = [{ workerId: null, workerName: "x" }, { workerName: "y" }];
    expect(withCurrentWorkerNames(items, names)).toBe(items);
  });
});

describe("withCurrentCoachNames", () => {
  it("주거코치 근무의 coachName을 현재 이름으로", () => {
    const shifts = [{ id: "h1", coachId: "c1", coachName: "박옛코치" }];
    expect(withCurrentCoachNames(shifts, names)).toEqual([{ id: "h1", coachId: "c1", coachName: "박코치" }]);
  });
});
