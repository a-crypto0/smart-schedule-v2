// src/features/settings/components/account/AccountClientsPicker.test.tsx
// @vitest-environment jsdom
// 계정 수정 창의 담당 대상자 — 고른 대상자는 목록을 넘기지 않아도 위에 칩으로 보이고(사용자 요청 2026-12-16), 칩의 ×와 목록의 체크가 같은 토글이다.
// 검색으로 목록을 좁혀도 칩은 그대로 남는다.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { AccountClientsPicker } from "@/features/settings/components/account/AccountClientsPicker";
import type { Client } from "@/types";

const client = (id: string, name: string) => ({ id, name } as Client);
const CLIENTS = [client("c1", "가나다"), client("c2", "라마바"), client("c3", "사아자")];

function Harness({ initial, clients = CLIENTS }: { initial: string[]; clients?: Client[] | null }) {
  const [ids, setIds] = useState(new Set(initial));
  const toggle = (id: string) =>
    setIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return <AccountClientsPicker clients={clients} assignedIds={ids} onToggle={toggle} />;
}

const chipNames = () =>
  within(screen.getByRole("list", { name: "고른 담당 대상자" }))
    .getAllByRole("listitem")
    .map((li) => li.textContent?.replace("×", "").trim());

describe("AccountClientsPicker", () => {
  it("고른 대상자를 목록 순서대로 칩으로 보인다", () => {
    render(<Harness initial={["c3", "c1"]} />);
    expect(screen.getByText("담당 대상자 (2명)")).toBeTruthy();
    expect(chipNames()).toEqual(["가나다", "사아자"]);
  });

  it("아무도 고르지 않았으면 칩 줄을 그리지 않는다", () => {
    render(<Harness initial={[]} />);
    expect(screen.queryByRole("list", { name: "고른 담당 대상자" })).toBeNull();
  });

  it("목록에서 체크하면 칩이 생기고, 칩의 ×로 빼면 체크도 풀린다", () => {
    render(<Harness initial={["c1"]} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "라마바" }));
    expect(chipNames()).toEqual(["가나다", "라마바"]);

    fireEvent.click(screen.getByRole("button", { name: "가나다 담당 빼기" }));
    expect(chipNames()).toEqual(["라마바"]);
    expect((screen.getByRole("checkbox", { name: "가나다" }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText("담당 대상자 (1명)")).toBeTruthy();
  });

  it("검색으로 목록을 좁혀도 고른 칩은 그대로 남는다", () => {
    render(<Harness initial={["c1", "c3"]} />);
    fireEvent.change(screen.getByRole("textbox", { name: "대상자 검색" }), { target: { value: "라마" } });
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(chipNames()).toEqual(["가나다", "사아자"]);
  });

  it("목록을 받는 중이면 칩도 목록도 없이 안내만", () => {
    render(<Harness initial={["c1"]} clients={null} />);
    expect(screen.getByRole("status").textContent).toContain("불러오는 중");
    expect(screen.queryByRole("list", { name: "고른 담당 대상자" })).toBeNull();
  });
});
