// @vitest-environment jsdom
// src/features/settings/components/AvailabilityPasteBox.test.tsx
// 근무 불가 문자 붙여넣기 — 보내기 전 안내(B5-010)와 '해석하기'를 눌러야만 보낸다는 것.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Worker } from "@/types";

const mocks = vi.hoisted(() => ({ parse: vi.fn() }));
vi.mock("@/services/ai-parse.service", () => ({ parseAvailabilityText: mocks.parse }));
import { AvailabilityPasteBox } from "./AvailabilityPasteBox";

const workers = [{ id: "w1", name: "김영희" }, { id: "w2", name: "박철수" }] as Worker[];

describe("AvailabilityPasteBox", () => {
  beforeEach(() => {
    mocks.parse.mockReset();
    mocks.parse.mockResolvedValue({ entries: [] });
  });

  it("보내기 전에 무엇이 구글 AI로 가는지와 앱이 글을 저장하지 않는다는 것을 알린다 (B5-010)", () => {
    render(<AvailabilityPasteBox year={2026} month={11} workers={workers} onConfirm={vi.fn()} />);
    const notice = screen.getByText(/구글 AI\(Gemini\)로 보내 읽게 합니다/);
    expect(notice.textContent).toContain("붙여 넣은 글과, 글에 이름이 나온 지원인력의 이름");
    expect(notice.textContent).toContain("이 앱은 보낸 글을 저장하지 않습니다");
    expect(notice.textContent).toContain("병명 같은 자세한 사정은 빼고");
  });

  it("붙여 넣기만으로는 보내지 않고 '해석하기'를 눌러야 보낸다", async () => {
    render(<AvailabilityPasteBox year={2026} month={11} workers={workers} onConfirm={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("근무 불가 사정 붙여넣기"), { target: { value: "영희 선생님 15일 병원" } });
    expect(mocks.parse).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "해석하기" }));
    await waitFor(() => expect(mocks.parse).toHaveBeenCalledTimes(1));
    expect(mocks.parse.mock.calls[0][0]).toMatchObject({ text: "영희 선생님 15일 병원", year: 2026, month: 11 });
  });
});
