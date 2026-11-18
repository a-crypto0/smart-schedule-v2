// @vitest-environment jsdom
// src/features/calendar/components/MultiSelectFilter.test.tsx
// 달력 툴바의 대상자·지원인력·팀·바우처 필터가 전부 이 컴포넌트다. 지원인력이 150명이라
// 부분일치만으로는 안 좁혀져 초성을 붙였고, 문구를 바꿔도 접근성 이름은 고정되어야 한다
// (스크린리더와 e2e가 그 이름으로 입력을 찾는다).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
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

// 바깥 닫기는 바깥 mousedown·바깥 터치로(iPhone 바깥 탭 — 사용자 결정 2026-11-18, 예전에는 터치를 듣지 않았다).
// 문서 Esc는 듣지 않는다(A6-072 묶기 전 동작 그대로).
describe("MultiSelectFilter 닫기", () => {
  function renderWithOutside() {
    render(
      <div>
        <span data-testid="outside">바깥</span>
        <MultiSelectFilter label="지원인력" items={items} selectedIds={[]} onChange={vi.fn()} searchLabel="지원인력 검색" />
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: /지원인력 전체/ }));
    return screen.getByTestId("outside");
  }
  const listOpen = () => screen.queryByLabelText("지원인력 검색") !== null;

  it("바깥 mousedown으로 닫히고 안쪽 mousedown으로는 닫히지 않는다", () => {
    const outside = renderWithOutside();
    fireEvent.mouseDown(screen.getByLabelText("지원인력 검색"));
    expect(listOpen()).toBe(true);
    fireEvent.mouseDown(outside);
    expect(listOpen()).toBe(false);
  });

  it("바깥 touchstart(iPhone 탭)로 닫힌다", () => {
    const outside = renderWithOutside();
    fireEvent.touchStart(outside);
    expect(listOpen()).toBe(false);
  });

  it("안쪽 touchstart로는 닫히지 않고, 항목을 탭하면 그대로 체크된다", () => {
    const onChange = vi.fn();
    render(
      <div>
        <span data-testid="outside">바깥</span>
        <MultiSelectFilter label="지원인력" items={items} selectedIds={[]} onChange={onChange} searchLabel="지원인력 검색" />
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: /지원인력 전체/ }));
    const first = screen.getAllByRole("checkbox")[0];
    fireEvent.touchStart(screen.getByLabelText("지원인력 검색"));
    fireEvent.touchStart(first);
    expect(listOpen()).toBe(true);
    fireEvent.click(first);
    expect(onChange).toHaveBeenCalledWith(["w1"]);
  });

  it("문서 Esc로는 닫히지 않는다", () => {
    renderWithOutside();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(listOpen()).toBe(true);
  });
});

// 주거코치의 대상자 검색(서버 모드). 서버가 2글자 미만을 빈 결과로 돌려주고 사용자별 한도를 두므로
// (A3-011·B5-004) 화면은 짧은 질의를 묻지 않고, 실패를 "결과 없음"과 구분해 알린다.
describe("MultiSelectFilter — 서버 검색", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  function renderSearch(onSearch: (query: string) => Promise<{ id: string; name: string }[]>) {
    vi.useFakeTimers();
    render(
      <MultiSelectFilter
        label="대상자"
        items={[]}
        selectedIds={[]}
        onChange={vi.fn()}
        searchLabel="대상자 검색"
        onSearch={onSearch}
        searchMinLength={2}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /대상자 전체/ }));
  }

  async function type(value: string) {
    fireEvent.change(screen.getByLabelText("대상자 검색"), { target: { value } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  }

  it("최소 글자 수보다 짧으면 서버에 묻지 않고 몇 글자가 필요한지 알린다", async () => {
    const onSearch = vi.fn(async () => [{ id: "c1", name: "김민수" }]);
    renderSearch(onSearch);
    await type("김");
    expect(onSearch).not.toHaveBeenCalled();
    expect(screen.getByText("이름을 2글자 이상 입력해 주세요")).toBeTruthy();

    await type("김민");
    expect(onSearch).toHaveBeenCalledWith("김민");
    expect(listedNames()).toEqual(["김민수"]);
  });

  it("검색이 실패하면(호출 한도 등) '결과 없음'이 아니라 다시 시도하라고 알린다", async () => {
    renderSearch(vi.fn(async () => { throw new Error("client-search-429"); }));
    await type("김민");
    expect(screen.getByText("검색하지 못했습니다. 잠시 후 다시 시도해 주세요.")).toBeTruthy();
    expect(screen.queryByText("검색 결과가 없습니다")).toBeNull();
  });
});
