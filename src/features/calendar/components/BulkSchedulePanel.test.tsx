// src/features/calendar/components/BulkSchedulePanel.test.tsx
// @vitest-environment jsdom
// 일괄 수정이 서버와 같은 판정으로 계획을 짜는지 — 2인 동시 지원 표시를 실어 보내고(A2-007), 서버가 거부할 근무는
// 이유를 보이며 미리 건너뛴다(3-2). 옛 패널은 짝 근무를 늘 "충돌"로 빼고, 담당 밖 인력을 그대로 보내 배치째 거부됐다.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Schedule, Worker } from "@/types";

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  fetchValidation: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/services/schedule.service", () => ({ saveSchedulesBatch: mocks.save }));
vi.mock("@/services/schedule-queries.service", () => ({ fetchSchedulesForRangeValidation: mocks.fetchValidation }));
vi.mock("react-hot-toast", () => ({ default: { success: mocks.success, error: mocks.error } }));

import { BulkSchedulePanel } from "./BulkSchedulePanel";

const ADMIN = { uid: "admin-1", role: "admin", roles: ["admin"] } as AppUser;
const clients: Client[] = [{ id: "c1", name: "가나다", assigneeIds: ["w1", "w2"], isActive: true, createdAt: "" }];
const workers: Worker[] = [
  { id: "w1", name: "일번", role: "worker", roles: ["worker"], isActive: true, createdAt: "" },
  { id: "w2", name: "이번", role: "worker", roles: ["worker"], isActive: true, createdAt: "" },
  { id: "w3", name: "삼번", role: "worker", roles: ["worker"], isActive: true, createdAt: "" },
];

function shift(over: Partial<Schedule>): Schedule {
  return {
    id: "s1", date: "2026-09-07", clientId: "c1", clientName: "가나다", service: "활동지원",
    workerId: "w1", workerName: "일번", startTime: "09:00", endTime: "12:00", hours: 3, note: "",
    createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
    ...over,
  };
}

const pairA = shift({ id: "pair-a", pairSupport: true });
const pairB = shift({ id: "pair-b", workerId: "w2", workerName: "이번", pairSupport: true });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.fetchValidation.mockResolvedValue([pairA, pairB]);
  mocks.save.mockResolvedValue([]);
});

function panel(editTargets: Schedule[]) {
  const onClose = vi.fn();
  render(
    <BulkSchedulePanel
      mode="edit" selectedDates={["2026-09-07"]} editTargets={editTargets} clients={clients} workers={workers}
      holidaySet={new Set()} user={ADMIN} validationScope={null} onClose={onClose}
    />,
  );
  return { onClose };
}

describe("일괄 수정 — 서버와 같은 판정", () => {
  it("2인 동시 지원 짝의 메모를 바꾸면 표시를 실어 저장한다", async () => {
    const { onClose } = panel([pairA]);
    fireEvent.click(screen.getByLabelText("메모"));
    fireEvent.change(screen.getByPlaceholderText("선택사항"), { target: { value: "함께 외출" } });
    const save = await screen.findByRole("button", { name: "1건 저장" });
    fireEvent.click(save);

    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0][0]).toEqual([{
      id: "pair-a", date: "2026-09-07", clientId: "c1", service: "활동지원", workerId: "w1",
      startTime: "09:00", endTime: "12:00", note: "함께 외출", pairSupport: true,
    }]);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("저장하는 동안은 바탕·닫기 단추·Esc·취소로 닫히지 않고, 끝나면 닫힌다(A5-041)", async () => {
    let finish: (value: string[]) => void = () => {};
    mocks.save.mockReturnValue(new Promise<string[]>((resolve) => { finish = resolve; }));
    const { onClose } = panel([pairA]);
    fireEvent.click(screen.getByLabelText("메모"));
    fireEvent.change(screen.getByPlaceholderText("선택사항"), { target: { value: "함께 외출" } });
    fireEvent.click(await screen.findByRole("button", { name: "1건 저장" }));
    await screen.findByRole("button", { name: "저장 중..." });

    const drawer = screen.getByRole("dialog", { name: "일괄 수정 — 1일 선택" });
    expect(screen.getByRole("button", { name: "닫기" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "취소" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "일괄 작업 패널 닫기" }));
    fireEvent.keyDown(drawer, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();

    finish([]);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("2인 지원이 없는 서비스로 바꾸려 하면 건너뛰고 근무 창에서 바꾸라고 알린다", async () => {
    panel([pairA]);
    fireEvent.click(screen.getByLabelText("서비스"));
    fireEvent.change(screen.getByRole("combobox", { name: "서비스" }), { target: { value: "방문요양" } });

    expect(await screen.findByText("2인 동시 지원 근무라 1건 건너뜀 — 서비스는 근무 창에서 바꾸세요")).toBeTruthy();
    expect((screen.getByRole("button", { name: "0건 저장" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("담당이 아닌 지원인력으로 바꾸려 하면 보내지 않고 이유를 보인다", async () => {
    mocks.fetchValidation.mockResolvedValue([shift({ id: "plain" })]);
    panel([shift({ id: "plain" })]);
    fireEvent.click(screen.getByLabelText("지원인력"));
    fireEvent.change(screen.getByRole("combobox", { name: "지원인력" }), { target: { value: "w3" } });

    expect(await screen.findByText("담당이 아니거나 사용 중지된 지원인력·대상자라 1건 건너뜀")).toBeTruthy();
    expect(mocks.save).not.toHaveBeenCalled();
  });
});

/** 토스트 내용의 글자 — 지우기 단추가 붙은 안내는 그려서 읽는다(단추 이름도 들어간다). */
function toastText(content: unknown): string {
  if (typeof content === "string") return content;
  const { container, unmount } = render((content as (t: { id: string }) => ReactElement)({ id: "t" }));
  const text = container.textContent ?? "";
  unmount();
  return text;
}

describe("일괄 작성·수정 — 바로 저장 안내와 '방금 만든 N건 지우기' (설계 D9-02)", () => {
  it("일괄 작성은 끝 안내에 만든 근무를 지우는 단추를 붙인다", async () => {
    mocks.fetchValidation.mockResolvedValue([]);
    mocks.save.mockResolvedValue(["n1", "n2"]);
    const onClose = vi.fn();
    render(
      <BulkSchedulePanel
        mode="create" selectedDates={["2026-09-07", "2026-09-08"]} editTargets={[]} clients={clients} workers={workers}
        holidaySet={new Set()} user={ADMIN} validationScope={null} presetClientId="c1" onClose={onClose}
      />,
    );
    expect(screen.getByRole("note").textContent).toContain("방금 만든 N건 지우기");
    fireEvent.change(screen.getByLabelText("지원인력"), { target: { value: "w1" } });
    const save = await screen.findByRole("button", { name: "2건 저장" });
    fireEvent.click(save);

    await waitFor(() => expect(mocks.success).toHaveBeenCalledTimes(1));
    const text = toastText(mocks.success.mock.calls[0][0]);
    expect(text).toContain("2건을 생성했습니다.");
    expect(text).toContain("방금 만든 2건 지우기");
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("일괄 수정은 바로 저장한다고만 적고 끝 안내에 지우기 단추가 없다(새로 만든 근무가 없다)", async () => {
    panel([pairA]);
    expect(screen.getByRole("note").textContent).toContain("실제 근무에 바로 저장합니다.");
    expect(screen.getByRole("note").textContent).not.toContain("지우기");
    fireEvent.click(screen.getByLabelText("메모"));
    fireEvent.change(screen.getByPlaceholderText("선택사항"), { target: { value: "함께 외출" } });
    fireEvent.click(await screen.findByRole("button", { name: "1건 저장" }));

    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("1건을 수정했습니다."));
  });
});
