// @vitest-environment jsdom
// src/features/settings/components/HouseCoachRosterImportPanel.test.tsx
// 근무표 CSV 가져오기도 근무 코드의 휴게 0분을 키째 0으로 보내야 한다(A6-001) — 빠지면 서버가
// 키 없는 문서로 저장하고 급여가 레거시 기본값 60분을 공제한다.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HouseCoachShiftPreset, Worker } from "@/types";

const services = vi.hoisted(() => ({
  saveHouseCoachShiftsBatch: vi.fn(async (_items: unknown[]) => {}),
}));

vi.mock("@/services/house-coach.service", () => services);
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import { HouseCoachRosterImportPanel } from "./HouseCoachRosterImportPanel";

const coach: Worker = {
  id: "coach-1", name: "김코치", role: "coach", roles: ["coach"], isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
};

const presets: HouseCoachShiftPreset[] = [
  { code: "D0", startTime: "09:00", endTime: "13:00", isOvernightEnd: false, breakMinutes: 0, nightBreakMinutes: 0 },
  { code: "N10", startTime: "20:00", endTime: "09:00", isOvernightEnd: true, breakMinutes: 180, nightBreakMinutes: 180 },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("HouseCoachRosterImportPanel 휴게 0분", () => {
  it("휴게 0분 코드 칸은 breakMinutes 0을 실어 등록한다", async () => {
    const { container } = render(
      <HouseCoachRosterImportPanel
        coaches={[coach]} presets={presets} existingShifts={[]}
        year={2026} month={7} userUid="admin-1" onClose={() => {}}
      />,
    );
    const file = new File(["코치,1,2\n김코치,D0,N10\n"], "roster.csv", { type: "text/csv" });
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    await screen.findByText("등록 대상 미리보기");

    fireEvent.click(screen.getByRole("button", { name: "등록" }));
    await waitFor(() => expect(services.saveHouseCoachShiftsBatch).toHaveBeenCalledTimes(1));

    const items = services.saveHouseCoachShiftsBatch.mock.calls[0][0];
    expect(items).toEqual([
      expect.objectContaining({ date: "2026-07-01", shiftCode: "D0", breakMinutes: 0, nightBreakMinutes: 0 }),
      expect.objectContaining({ date: "2026-07-02", shiftCode: "N10", breakMinutes: 180, nightBreakMinutes: 180 }),
    ]);
  });
});
