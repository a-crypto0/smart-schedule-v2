// src/features/settings/components/HouseCoachRosterImportPanel.test.tsx
// @vitest-environment jsdom
// 근무표 CSV 가져오기도 근무 코드의 휴게 0분을 키째 0으로 보내야 한다(A6-001) — 빠지면 서버가
// 키 없는 문서로 저장하고 급여가 레거시 기본값 60분을 공제한다.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HouseCoachShiftPreset, Worker } from "@/types";

const services = vi.hoisted(() => ({
  saveHouseCoachShiftsBatch: vi.fn(async (_items: unknown[]) => {}),
}));
const download = vi.hoisted(() => vi.fn());

vi.mock("@/services/house-coach.service", () => services);
vi.mock("@/utils/downloadTextFile", () => ({ downloadTextFile: download }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import toast from "react-hot-toast";
import { generateHouseCoachRosterTemplate } from "@/domain/shared/csv/houseCoachRoster";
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

describe("HouseCoachRosterImportPanel 양식(E63 — 양식 단추는 이 패널 하나)", () => {
  it("이 달의 코치·날짜로 만든 CSV를 'house_coach_roster_YYYY-MM.csv'로 내려받는다", () => {
    render(
      <HouseCoachRosterImportPanel
        coaches={[coach]} presets={presets} existingShifts={[]}
        year={2026} month={7} userUid="admin-1" onClose={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "템플릿 다운로드" }));
    expect(download).toHaveBeenCalledWith(generateHouseCoachRosterTemplate([coach], 2026, 7), "house_coach_roster_2026-07.csv");
  });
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

// 같은 날짜를 여럿이 동시에 저장하면(근무 저장과 같은 날짜 락) 서버가 409 `schedule-busy`를 준다(사용자 결정 2026-11-18).
// 예전에는 코드를 그대로 "등록 중 오류가 발생했습니다: schedule-busy"로 보였다 — 다른 주거코치 화면처럼 다시 시도하라고 알리고,
// 자동으로 다시 보내지 않는다. 묶음(200칸)마다 독립 요청이라 앞 묶음이 들어간 뒤 몰리면, 다시 누를 때 남은 칸만 보낸다.
describe("HouseCoachRosterImportPanel 저장이 몰렸을 때(schedule-busy) — 수동 재시도", () => {
  const BUSY = "같은 날짜를 다른 사람이 동시에 저장하고 있어 이번 저장이 반영되지 않았습니다. 잠시 후 다시 시도해 주세요.";

  async function loadCsv(coaches: Worker[], csv: string, onClose = vi.fn()) {
    const { container } = render(
      <HouseCoachRosterImportPanel
        coaches={coaches} presets={presets} existingShifts={[]}
        year={2026} month={7} userUid="admin-1" onClose={onClose}
      />,
    );
    const file = new File([csv], "roster.csv", { type: "text/csv" });
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    await screen.findByText("등록 대상 미리보기");
    return onClose;
  }

  it("잠시 후 다시 시도하라고 알리고 닫지 않는다 — 한 번만 보내고, 다시 누르면 같은 칸을 보낸다", async () => {
    services.saveHouseCoachShiftsBatch.mockRejectedValueOnce(new Error("schedule-busy"));
    const onClose = await loadCsv([coach], "코치,1,2\n김코치,D0,N10\n");

    fireEvent.click(screen.getByRole("button", { name: "등록" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(BUSY));
    expect(services.saveHouseCoachShiftsBatch).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "등록" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(services.saveHouseCoachShiftsBatch.mock.calls[1][0]).toEqual(services.saveHouseCoachShiftsBatch.mock.calls[0][0]);
  });

  it("앞 묶음이 등록된 뒤 몰리면 등록된 건수를 함께 알리고, 다시 누르면 남은 칸만 보낸다", async () => {
    // 코치 7명 × 31일 = 217칸 → 200칸 + 17칸 두 요청.
    const coaches = Array.from({ length: 7 }, (_, index): Worker => ({ ...coach, id: `coach-${index + 1}`, name: `코치${index + 1}` }));
    const days = Array.from({ length: 31 }, (_, index) => index + 1);
    const csv = [`코치,${days.join(",")}`, ...coaches.map((c) => `${c.name},${days.map(() => "D0").join(",")}`)].join("\n");
    services.saveHouseCoachShiftsBatch
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("schedule-busy"));
    const onClose = await loadCsv(coaches, csv);

    fireEvent.click(screen.getByRole("button", { name: "등록" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
      `217건 중 앞 200건은 등록됐고 나머지 17건은 등록되지 않았습니다. ${BUSY}`,
    ));
    const [first, second] = services.saveHouseCoachShiftsBatch.mock.calls.map(([items]) => items);
    expect([first.length, second.length]).toEqual([200, 17]);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "등록" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(services.saveHouseCoachShiftsBatch).toHaveBeenCalledTimes(3);
    expect(services.saveHouseCoachShiftsBatch.mock.calls[2][0]).toEqual(second);
  });
});
