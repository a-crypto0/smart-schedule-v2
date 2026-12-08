// src/features/settings/components/AvailabilityPasteBox.test.tsx
// @vitest-environment jsdom
// 근무 불가 문자 붙여넣기 — 보내기 전 안내(B5-010), '해석하기'를 눌러야만 보낸다는 것,
// 저장되는 사유는 사람이 본 '사유' 칸 값뿐이라는 것(B5-010).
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
    expect(notice.textContent).toContain("저장하면 확인한 행의 날짜·시간과 ‘사유’ 칸만 남습니다");
  });

  it("붙여 넣기만으로는 보내지 않고 '해석하기'를 눌러야 보낸다", async () => {
    render(<AvailabilityPasteBox year={2026} month={11} workers={workers} onConfirm={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("근무 불가 사정 붙여넣기"), { target: { value: "영희 선생님 15일 병원" } });
    expect(mocks.parse).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "해석하기" }));
    await waitFor(() => expect(mocks.parse).toHaveBeenCalledTimes(1));
    expect(mocks.parse.mock.calls[0][0]).toMatchObject({ text: "영희 선생님 15일 병원", year: 2026, month: 11 });
  });

  describe("저장할 사유 (B5-010)", () => {
    const ENTRY = {
      workerId: "w1", workerLabel: "영희", dates: [{ kind: "day", day: 15 }],
      reason: "허리 수술", sourceText: "영희 선생님 15일 허리 수술",
    };

    async function parseOneRow(onConfirm = vi.fn().mockResolvedValue(undefined)) {
      mocks.parse.mockResolvedValue({ entries: [ENTRY] });
      render(<AvailabilityPasteBox year={2026} month={11} workers={workers} onConfirm={onConfirm} />);
      fireEvent.change(screen.getByLabelText("근무 불가 사정 붙여넣기"), { target: { value: ENTRY.sourceText } });
      fireEvent.click(screen.getByRole("button", { name: "해석하기" }));
      const reason = await screen.findByLabelText("저장할 사유");
      return { onConfirm, reason: reason as HTMLInputElement };
    }

    async function save(onConfirm: ReturnType<typeof vi.fn>) {
      fireEvent.click(screen.getByRole("button", { name: "확인한 1건 저장" }));
      await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
      return onConfirm.mock.calls[0][0] as Map<string, unknown>;
    }

    it("AI가 쓴 사유를 행의 '사유' 칸에 보이고, 그대로 저장하면 보인 값이 저장된다", async () => {
      const { onConfirm, reason } = await parseOneRow();
      expect(reason.value).toBe("허리 수술");
      const saved = await save(onConfirm);
      expect(saved.get("w1")).toEqual([{ date: "2026-11-15", reason: "허리 수술" }]);
    });

    it("사유 칸을 지우면 사유 없이 저장된다 — 보이지 않는 사유는 남지 않는다", async () => {
      const { onConfirm, reason } = await parseOneRow();
      fireEvent.change(reason, { target: { value: "" } });
      const saved = await save(onConfirm);
      expect(saved.get("w1")).toEqual([{ date: "2026-11-15" }]);
    });

    it("사유 칸을 고치면 고친 값이 저장된다", async () => {
      const { onConfirm, reason } = await parseOneRow();
      fireEvent.change(reason, { target: { value: " 병원 " } });
      const saved = await save(onConfirm);
      expect(saved.get("w1")).toEqual([{ date: "2026-11-15", reason: "병원" }]);
    });
  });
});
