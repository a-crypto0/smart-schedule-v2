// src/features/settings/components/client/AssigneePicker.test.tsx
// @vitest-environment jsdom
// 담당자 배정은 이 앱에서 "근무를 등록할 수 있는가"를 정한다 — 고르지 못하면 그 대상자의
// 근무표를 아예 못 만든다. 그래서 150명 목록에서 ①찾고 ②지금 누가 담당인지 보고 ③빼는
// 세 동작이 검색어와 무관하게 항상 가능해야 한다. 아래가 그 셋을 고정한다. 사용 중지된 담당자도 보여 뺄 수 있다(설계 D4-02 ②).
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AssigneePicker } from "@/features/settings/components/client/AssigneePicker";
import type { AppUser } from "@/types";

const user = (uid: string, name: string, roles: AppUser["roles"] = ["worker"]): AppUser => ({
  uid,
  loginId: uid,
  name,
  role: roles![0],
  roles,
  email: `${uid}@center.local`,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
});

const staffList: AppUser[] = [
  user("u1", "김가순"),
  user("u2", "김정우"),
  user("u3", "박한나"),
  user("u4", "이복지", ["staff"]),
];

const searchBox = () => screen.getByLabelText("담당자 이름 검색");

/** 후보 목록(체크박스 영역)에 보이는 이름 — 위쪽 "배정됨" 칩과 섞이지 않게 체크박스만 센다. */
const candidateNames = () =>
  screen.getAllByRole("checkbox").map((box) => box.closest("label")!.textContent!.trim());

function renderPicker(assigned: string[] = []) {
  const onToggle = vi.fn();
  render(
    <AssigneePicker staffList={staffList} assignedIds={new Set(assigned)} onToggle={onToggle} />,
  );
  return { onToggle };
}

describe("AssigneePicker", () => {
  it("lists every active candidate before anything is typed", () => {
    renderPicker();

    expect(candidateNames()).toEqual(["이복지", "김가순", "김정우", "박한나"]);
  });

  it("narrows the candidates by a name fragment", () => {
    renderPicker();
    fireEvent.change(searchBox(), { target: { value: "가순" } });

    expect(candidateNames()).toEqual(["김가순"]);
  });

  it("narrows the candidates by 초성", () => {
    // 이름 세 글자 목록에서 부분일치는 잘 안 좁혀진다 — 초성이 실제로 쓰는 길이다.
    renderPicker();
    fireEvent.change(searchBox(), { target: { value: "ㄱㅈㅇ" } });

    expect(candidateNames()).toEqual(["김정우"]);
  });

  it("says so when nothing matches instead of showing an empty box", () => {
    renderPicker();
    fireEvent.change(searchBox(), { target: { value: "없는사람" } });

    expect(screen.getByText('"없는사람"에 해당하는 인력이 없습니다.')).toBeTruthy();
  });

  it("assigns the only remaining match on Enter and clears the query", () => {
    const { onToggle } = renderPicker();
    fireEvent.change(searchBox(), { target: { value: "ㅂㅎㄴ" } });
    fireEvent.keyDown(searchBox(), { key: "Enter" });

    expect(onToggle).toHaveBeenCalledWith("u3");
    expect((searchBox() as HTMLInputElement).value).toBe("");
  });

  it("does not guess when more than one candidate is left", () => {
    const { onToggle } = renderPicker();
    fireEvent.change(searchBox(), { target: { value: "ㄱ" } });
    fireEvent.keyDown(searchBox(), { key: "Enter" });

    expect(onToggle).not.toHaveBeenCalled();
  });

  it("keeps the assigned people visible while a search hides them", () => {
    // 검색으로 후보를 좁혀도 "지금 누가 담당인지"는 사라지면 안 된다.
    renderPicker(["u1"]);
    fireEvent.change(searchBox(), { target: { value: "박" } });

    expect(candidateNames()).toEqual(["박한나"]);
    expect(within(screen.getByTitle("김가순 담당 해제")).getByText("김가순")).toBeTruthy();
  });

  it("unassigns from the chip so removing does not need a second search", () => {
    const { onToggle } = renderPicker(["u1"]);
    fireEvent.click(screen.getByTitle("김가순 담당 해제"));

    expect(onToggle).toHaveBeenCalledWith("u1");
  });

  // 후보 목록은 접어 둔다(사용자 요청 2026-12-16) — 담당이 있으면 칩과 검색만 보이고, 검색하거나 펼칠 때 목록이 나온다.
  it("folds the candidate list once someone is assigned, and opens it on search or on request", () => {
    renderPicker(["u1"]);
    expect(screen.queryAllByRole("checkbox")).toEqual([]);
    expect(within(screen.getByTitle("김가순 담당 해제")).getByText("김가순")).toBeTruthy();

    fireEvent.change(searchBox(), { target: { value: "박" } });
    expect(candidateNames()).toEqual(["박한나"]);
    fireEvent.change(searchBox(), { target: { value: "" } });
    expect(screen.queryAllByRole("checkbox")).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: /목록 펼치기/ }));
    expect(candidateNames()).toEqual(["이복지", "김가순", "김정우", "박한나"]);
    fireEvent.click(screen.getByRole("button", { name: /목록 접기/ }));
    expect(screen.queryAllByRole("checkbox")).toEqual([]);
  });

  it("counts the directory and the current assignment", () => {
    renderPicker(["u1", "u2"]);

    expect(screen.getByText("전체 4명 · 배정 2명")).toBeTruthy();
  });

  it("leaves out deactivated accounts", () => {
    render(
      <AssigneePicker
        staffList={[...staffList, { ...user("u5", "퇴사자"), isActive: false }]}
        assignedIds={new Set()}
        onToggle={vi.fn()}
      />,
    );

    expect(candidateNames()).not.toContain("퇴사자");
  });

  // 담당 배열에 남은 사용 중지·없는 계정은 따로 보여 뺄 수 있다(설계 D4-02 ②) — 예전에는 보이지 않아 뺄 길이 없었다.
  it("shows deactivated and unknown assignees apart and removes them from the chip", () => {
    const onToggle = vi.fn();
    render(
      <AssigneePicker
        staffList={[...staffList, { ...user("u5", "퇴사자"), isActive: false }]}
        assignedIds={new Set(["u1", "u5", "ghost"])}
        onToggle={onToggle}
      />,
    );

    const row = screen.getByLabelText("사용 중지된 담당자");
    expect(within(row).getByText(/빼고 저장하세요/)).toBeTruthy();
    fireEvent.click(within(row).getByTitle("퇴사자 담당 해제"));
    fireEvent.click(within(row).getByTitle("목록에 없는 계정 담당 해제"));
    expect(onToggle.mock.calls).toEqual([["u5"], ["ghost"]]);
    expect(within(row).getByText("퇴사자 (사용 중지)")).toBeTruthy();
    expect(screen.getByText("전체 4명 · 배정 1명")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /목록 펼치기/ }));
    expect(candidateNames()).not.toContain("퇴사자");
  });
});
