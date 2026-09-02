// @vitest-environment jsdom
// src/components/ui/ClientSearchBox.test.tsx
// 홈에서 대상자를 찾는 유일한 입력이다. 이름 목록이 대부분 세 글자 한글이라 부분일치만
// 있으면 "김"으로 시작하는 수십 명이 그대로 남는다 — 초성으로 좁혀지는 것이 요점이다.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ClientSearchBox } from "@/components/ui/ClientSearchBox";

const clients = [
  { id: "c1", name: "김덕연" },
  { id: "c2", name: "김가순" },
  { id: "c3", name: "박서준" },
];

const input = () => screen.getByRole("combobox");
const optionNames = () => screen.getAllByRole("option").map((li) => li.textContent!.trim());

function renderBox() {
  const onSelect = vi.fn();
  render(<ClientSearchBox clients={clients} onSelect={onSelect} />);
  fireEvent.focus(input());
  return { onSelect };
}

describe("ClientSearchBox", () => {
  it("검색어가 비면 전체를 낸다", () => {
    renderBox();
    expect(optionNames()).toEqual(["김덕연", "김가순", "박서준"]);
  });

  it("이름 부분일치로 좁힌다", () => {
    renderBox();
    fireEvent.change(input(), { target: { value: "서준" } });
    expect(optionNames()).toEqual(["박서준"]);
  });

  it("자음만 입력하면 초성으로 좁힌다", () => {
    renderBox();
    fireEvent.change(input(), { target: { value: "ㄱㄷㅇ" } });
    expect(optionNames()).toEqual(["김덕연"]);
  });

  it("초성 접두사는 성이 같은 사람을 모두 남긴다", () => {
    renderBox();
    fireEvent.change(input(), { target: { value: "ㄱ" } });
    expect(optionNames()).toEqual(["김덕연", "김가순"]);
  });

  it("한 명만 남았을 때 Enter로 바로 고를 수 있다", () => {
    const { onSelect } = renderBox();
    fireEvent.change(input(), { target: { value: "ㄱㄷㅇ" } });
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("c1");
  });

  it("아무것도 안 걸리면 결과 없음을 알린다", () => {
    renderBox();
    fireEvent.change(input(), { target: { value: "ㅋㅋㅋ" } });
    expect(screen.getByText("검색 결과가 없습니다")).toBeTruthy();
  });
});
