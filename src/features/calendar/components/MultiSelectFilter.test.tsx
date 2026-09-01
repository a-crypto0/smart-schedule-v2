// @vitest-environment jsdom
// src/features/calendar/components/MultiSelectFilter.test.tsx
// 달력 툴바의 대상자·지원인력·팀·바우처 필터가 전부 이 컴포넌트다. 지원인력이 150명이라
// 부분일치만으로는 안 좁혀져 초성을 붙였고, 문구를 바꿔도 접근성 이름은 고정되어야 한다
// (스크린리더와 e2e가 그 이름으로 입력을 찾는다).
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MultiSelectFilter } from "@/features/calendar/components/MultiSelectFilter";

const items = [
  { id: "w1", name: "김덕연" },
  { id: "w2", name: "김가순" },
  { id: "w3", name: "박서준" },
];

const listedNames = () =>
  screen.getAllByRole("checkbox").map((box) => box.closest("label")!.textContent!.trim());

function renderFilter(props: Partial<React.ComponentProps<typeof MultiSelectFilter>> = {}) {
  const onChange = vi.fn();
  render(
    <MultiSelectFilter
      label="지원인력"
      items={items}
      selectedIds={[]}
      onChange={onChange}
      placeholder="이름·초성 (예: ㄱㄱㅅ)"
      searchLabel="지원인력 검색"
      {...props}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /지원인력 전체/ }));
  return { onChange };
}

describe("MultiSelectFilter", () => {
  it("검색어가 비면 전체를 낸다", () => {
    renderFilter();
    expect(listedNames()).toEqual(["김덕연", "김가순", "박서준"]);
  });

  it("자음만 입력하면 초성으로 좁힌다", () => {
    renderFilter();
    fireEvent.change(screen.getByLabelText("지원인력 검색"), { target: { value: "ㄱㄷㅇ" } });
    expect(listedNames()).toEqual(["김덕연"]);
  });

  it("이름 부분일치도 그대로 된다", () => {
    renderFilter();
    fireEvent.change(screen.getByLabelText("지원인력 검색"), { target: { value: "서준" } });
    expect(listedNames()).toEqual(["박서준"]);
  });

  it("접근성 이름은 searchLabel로 고정된다 — 안내 문구(placeholder)와 분리", () => {
    // 문구는 화면 폭에 맞춰 줄일 수 있어야 하고, 그때 스크린리더가 부르는 이름은
    // 바뀌면 안 된다.
    renderFilter();
    const box = screen.getByLabelText("지원인력 검색");
    expect(box.getAttribute("placeholder")).toBe("이름·초성 (예: ㄱㄱㅅ)");
  });

  it("searchLabel이 없으면 placeholder가 접근성 이름이 된다", () => {
    renderFilter({ searchLabel: undefined, placeholder: "바우처 검색" });
    expect(screen.getByLabelText("바우처 검색")).toBeTruthy();
  });
});
