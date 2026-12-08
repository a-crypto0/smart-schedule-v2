// src/domain/client/clientName.test.ts
import { describe, expect, it } from "vitest";
import {
  buildClientNameMap,
  resolveClientName,
  withCurrentClientNames,
} from "@/domain/client/clientName";
import type { Client } from "@/types";

const client = (id: string, name: string): Client => ({
  id,
  name,
  assignedStaffIds: [],
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
});

const nameById = buildClientNameMap([client("c1", "이영호"), client("c2", "박서준")]);

describe("resolveClientName", () => {
  it("대상자 문서의 현재 이름을 저장된 복사본보다 우선한다", () => {
    expect(resolveClientName("c1", "이영수", nameById)).toBe("이영호");
  });

  it("대상자 문서가 없으면 저장된 복사본으로 폴백한다", () => {
    // 비활성·삭제·담당 밖 대상자. 여기서 id를 대신 보여주면 담당 밖 대상자의 존재가 드러난다.
    expect(resolveClientName("gone", "옛이름", nameById)).toBe("옛이름");
  });
});

describe("withCurrentClientNames", () => {
  it("개명한 대상자의 이름만 현재 이름으로 바꾼다", () => {
    const items = [
      { id: "s1", clientId: "c1", clientName: "이영수" },
      { id: "s2", clientId: "c2", clientName: "박서준" },
    ];
    expect(withCurrentClientNames(items, nameById)).toEqual([
      { id: "s1", clientId: "c1", clientName: "이영호" },
      { id: "s2", clientId: "c2", clientName: "박서준" },
    ]);
  });

  it("대상자 문서가 없는 항목은 저장된 이름을 그대로 둔다", () => {
    const items = [{ id: "s1", clientId: "gone", clientName: "옛이름" }];
    expect(withCurrentClientNames(items, nameById)[0].clientName).toBe("옛이름");
  });

  it("clientId가 없는 항목(센터 공통 할일)을 건드리지 않는다", () => {
    const items = [{ id: "t1", clientName: "" }];
    const next = withCurrentClientNames(items, nameById);
    expect(next[0]).toBe(items[0]);
  });

  // ⚠️ 이 둘이 이 헬퍼의 존재 이유다. 달력 전체가 이 배열을 메모이제이션 의존성으로 쓰므로,
  // 개명이 없는 평상시에 새 배열을 만들면 화면이 매번 다시 그려지고 검증 조회 effect까지
  // 다시 돈다 — 읽기 예산(무료 한도)에 그대로 얹힌다.
  it("바뀐 것이 없으면 원본 배열을 그대로 돌려준다", () => {
    const items = [{ id: "s2", clientId: "c2", clientName: "박서준" }];
    expect(withCurrentClientNames(items, nameById)).toBe(items);
  });

  it("바뀐 항목이 있어도 바뀌지 않은 항목은 원본 객체를 유지한다", () => {
    const stale = { id: "s1", clientId: "c1", clientName: "이영수" };
    const intact = { id: "s2", clientId: "c2", clientName: "박서준" };
    const next = withCurrentClientNames([stale, intact], nameById);
    expect(next).not.toBe(stale);
    expect(next[1]).toBe(intact);
    expect(next[0]).not.toBe(stale);
  });

  it("빈 목록에서도 원본 배열을 그대로 돌려준다", () => {
    const items: Array<{ clientId?: string; clientName?: string }> = [];
    expect(withCurrentClientNames(items, nameById)).toBe(items);
  });
});
