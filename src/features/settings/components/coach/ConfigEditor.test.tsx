// src/features/settings/components/coach/ConfigEditor.test.tsx
// @vitest-environment jsdom
// 근무 코드·코치 급여 파라미터 편집 — 급여 파라미터를 관리자 전용 문서로 옮기는 저장(설계 D3-06).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigEditor } from "./ConfigEditor";
import type { HouseCoachConfig, HouseCoachPayParams, Worker } from "@/types";

const mocks = vi.hoisted(() => ({ save: vi.fn(async (_input: unknown) => {}) }));
vi.mock("@/services/house-coach.service", () => ({ saveHouseCoachConfig: mocks.save }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const coach = { id: "c1", name: "김코치", role: "coach", roles: ["coach"], isActive: true, createdAt: "" } as Worker;
const preset = { code: "N10", startTime: "20:00", endTime: "09:00", isOvernightEnd: true, breakMinutes: 180, nightBreakMinutes: 180 };
const params: Record<string, HouseCoachPayParams> = { c1: { dailyContractHours: 7, weeklyRestEligible: true } };
const MOVE_NOTICE = /관리자만 보는 곳으로 옮겨집니다/;

const saveButton = () => screen.getByRole("button", { name: "설정 저장" });

beforeEach(() => mocks.save.mockClear());

describe("ConfigEditor — 급여 파라미터 옮기기(설계 D3-06)", () => {
  it("프리셋 문서에 옛 사본이 남았으면 알리고, 고친 것이 없어도 '설정 저장'으로 그 값을 그대로 보낸다", async () => {
    const legacy: HouseCoachConfig = { presets: [preset], coachParams: params };
    render(<ConfigEditor coaches={[coach]} config={legacy} coachPay={{ coachParams: params, legacy: true }} />);

    expect(screen.getByText(MOVE_NOTICE)).toBeTruthy();
    expect(saveButton()).toHaveProperty("disabled", false);
    fireEvent.click(saveButton());
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save).toHaveBeenCalledWith({ presets: [preset], coachParams: params });
  });

  it("옮긴 뒤에는 안내가 없고 고친 것이 없으면 저장이 잠긴다 — 고치면 새 값을 보낸다", async () => {
    render(<ConfigEditor coaches={[coach]} config={{ presets: [preset] }} coachPay={{ coachParams: params, legacy: false }} />);

    expect(screen.queryByText(MOVE_NOTICE)).toBeNull();
    expect(saveButton()).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText("김코치 1일 소정근로시간"), { target: { value: "7.5" } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save).toHaveBeenCalledWith({ presets: [preset], coachParams: { c1: { dailyContractHours: 7.5, weeklyRestEligible: true } } });
  });

  it("급여 파라미터를 받기 전에는 프리셋을 고쳐도 저장할 수 없다 — 빈 파라미터로 덮지 않게", () => {
    render(<ConfigEditor coaches={[coach]} config={{ presets: [preset] }} coachPay={null} />);

    fireEvent.change(screen.getByLabelText("코드 이름"), { target: { value: "N9" } });
    expect(saveButton()).toHaveProperty("disabled", true);
    fireEvent.click(saveButton());
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
