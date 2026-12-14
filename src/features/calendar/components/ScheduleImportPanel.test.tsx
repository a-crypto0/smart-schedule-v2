// src/features/calendar/components/ScheduleImportPanel.test.tsx
// @vitest-environment jsdom
// 150건을 넘는 근무 CSV는 150건씩 독립 요청으로 나간다(A5-002). 중간 청크가 실패하면 몇 건이
// 저장됐는지 알리고, 다시 누르면 저장된 행을 또 보내지 않아야 한다(예전엔 첫 청크가 겹침으로 거부됐다).
// 서비스는 150건 넘는 묶음을 대상자 묶음별로 다시 모아 보내므로(B4-001) 저장된 행은 서비스가 알려 준 근무로 찾는다.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, ScheduleWriteInput, Worker } from "@/types";

const mocks = vi.hoisted(() => ({
  todayReads: vi.fn(),
  save: vi.fn(),
  fetchValidation: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/services/schedule.service", () => ({ saveSchedulesBatch: mocks.save }));
vi.mock("@/services/schedule-queries.service", () => ({ fetchSchedulesForRangeValidation: mocks.fetchValidation }));
// 하루 읽기 한도 안내(설계 D7-05)의 오늘 숫자 — 정하지 않으면(모의 초기화 뒤 포함) 못 받은 것(알리지 않는다).
vi.mock("@/services/firestore-usage.service", () => ({
  fetchTodayReads: async () => (await mocks.todayReads()) ?? { status: "unavailable" },
}));
vi.mock("react-hot-toast", () => ({ default: { success: mocks.success, error: mocks.error } }));

import { ScheduleImportPanel } from "./ScheduleImportPanel";

const TOTAL = 200;
const clients = Array.from({ length: TOTAL }, (_, i) => ({ id: `c${i}`, name: `대상자${i}`, assignedStaffIds: [], isActive: true, createdAt: "" })) as Client[];
const workers = Array.from({ length: TOTAL }, (_, i) => ({ id: `w${i}`, name: `지원인력${i}`, role: "worker", roles: ["worker"], isActive: true, createdAt: "" })) as Worker[];
const ADMIN = { uid: "admin-1", role: "admin", roles: ["admin"] } as AppUser;

// 대상자·지원인력이 모두 다른 같은 날 근무 200줄 — 서로 겹치지 않는다.
const csv = [
  "날짜,대상자,서비스,지원인력,시작,종료",
  ...clients.map((client, i) => `2026-10-05,${client.name},활동지원,지원인력${i},09:00,12:00`),
].join("\n");

beforeEach(() => {
  vi.resetAllMocks();
  mocks.fetchValidation.mockResolvedValue([]);
  mocks.save.mockImplementationOnce(async (items: ScheduleWriteInput[], onProgress?: Progress) => {
    onProgress?.(150, items.length, items.slice(0, 150), ["saved-id-1"]);
    throw new Error("schedule-rate-limit-exceeded");
  });
  mocks.save.mockResolvedValue([]);
});

async function selectFile(container: HTMLElement) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File([csv], "schedules.csv", { type: "text/csv" });
  // jsdom 버전에 따라 File.text()가 없을 수 있어 직접 붙인다.
  Object.defineProperty(file, "text", { value: async () => csv });
  fireEvent.change(input, { target: { files: [file] } });
}

const importButton = () => screen.getByRole("button", { name: "등록" }) as HTMLButtonElement;
type Progress = (done: number, total: number, saved: readonly ScheduleWriteInput[], createdIds: readonly string[]) => void;

/** 토스트 내용의 글자 — 지우기 단추가 붙은 안내는 그려서 읽는다(단추 이름도 들어간다). */
function toastText(content: unknown): string {
  if (typeof content === "string") return content;
  const { container, unmount } = render((content as (t: { id: string }) => ReactElement)({ id: "t" }));
  const text = container.textContent ?? "";
  unmount();
  return text;
}

describe("근무 CSV 가져오기 — 150건 초과 부분 반영 (A5-002)", () => {
  it("둘째 청크가 실패하면 저장된 건수를 알리고, 다시 누르면 저장된 줄을 또 보내지 않는다", async () => {
    // 겹치지 않는 기존 근무 1건 — 보내는 순서를 고르는 셈에 그대로 넘어간다(B4-001).
    const existing = { id: "old", date: "2026-10-04", clientId: "c0", workerId: "w0", service: "활동지원", startTime: "09:00", endTime: "12:00" };
    mocks.fetchValidation.mockResolvedValue([existing]);
    const onClose = vi.fn();
    const { container } = render(
      <ScheduleImportPanel clients={clients} workers={workers} holidaySet={new Set()}
        user={ADMIN} validationScope={null} onClose={onClose} />,
    );
    await selectFile(container);
    await waitFor(() => expect(importButton().disabled).toBe(false));
    expect(screen.getByText(/200건을 150건씩 2번에 나눠 저장합니다/)).toBeTruthy();

    fireEvent.click(importButton());

    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(toastText(mocks.error.mock.calls[0][0])).toContain("200건 중 먼저 보낸 150건은 저장됐고 나머지 50건은 저장되지 않았습니다");
    // 저장된 청크의 근무만 지우는 단추가 붙는다(설계 D9-02 — 서비스가 알려 준 id).
    expect(toastText(mocks.error.mock.calls[0][0])).toContain("방금 만든 1건 지우기");
    expect(onClose).not.toHaveBeenCalled();
    // 저장된 150줄은 목록에서 빠진다 — 다시 읽지 않는다(검증 조회는 파일을 고를 때 1회뿐).
    await waitFor(() => expect(screen.getByText(/등록 예정:/).textContent).toContain("50건"));
    expect(mocks.fetchValidation).toHaveBeenCalledTimes(1);

    fireEvent.click(importButton());

    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    expect(mocks.save.mock.calls[0][2]).toEqual([existing]);
    expect(mocks.save.mock.calls[1][2]).toEqual([existing]);
    const firstChunk = new Set(mocks.save.mock.calls[0][0].slice(0, 150).map((item: ScheduleWriteInput) => item.clientId));
    const retried: ScheduleWriteInput[] = mocks.save.mock.calls[1][0];
    expect(retried).toHaveLength(50);
    expect(retried.filter((item) => firstChunk.has(item.clientId))).toEqual([]);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("서비스가 앞부분이 아닌 근무를 저장했다고 알리면(대상자 묶음별 순서) 그 줄만 빼고 다시 보낸다", async () => {
    // 첫 응답: 50~199번 줄(150건)이 저장됐다 — 넘긴 목록의 앞 150건이 아니다.
    mocks.save.mockReset();
    mocks.save.mockImplementationOnce(async (items: ScheduleWriteInput[], onProgress?: Progress) => {
      onProgress?.(150, items.length, items.slice(50), ["saved-id-1"]);
      throw new Error("schedule-rate-limit-exceeded");
    });
    mocks.save.mockResolvedValue([]);
    const { container } = render(
      <ScheduleImportPanel clients={clients} workers={workers} holidaySet={new Set()}
        user={ADMIN} validationScope={null} onClose={() => {}} />,
    );
    await selectFile(container);
    await waitFor(() => expect(importButton().disabled).toBe(false));

    fireEvent.click(importButton());
    await waitFor(() => expect(screen.getByText(/등록 예정:/).textContent).toContain("50건"));
    fireEvent.click(importButton());

    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    const sent: ScheduleWriteInput[] = mocks.save.mock.calls[0][0];
    expect(mocks.save.mock.calls[1][0]).toEqual(sent.slice(0, 50));
  });

  it("머리에 실제 근무에 바로 저장한다고 적고, 끝 안내에 만든 근무를 지우는 단추를 붙인다 (설계 D9-02)", async () => {
    mocks.save.mockReset();
    mocks.save.mockResolvedValue(["n1"]);
    const onClose = vi.fn();
    const { container } = render(
      <ScheduleImportPanel clients={clients} workers={workers} holidaySet={new Set()}
        user={ADMIN} validationScope={null} onClose={onClose} />,
    );
    expect(screen.getByRole("note").textContent).toContain("실제 근무에 바로 저장합니다.");
    await selectFile(container);
    await waitFor(() => expect(importButton().disabled).toBe(false));

    fireEvent.click(importButton());

    await waitFor(() => expect(mocks.success).toHaveBeenCalledTimes(1));
    const text = toastText(mocks.success.mock.calls[0][0]);
    expect(text).toContain("200건의 근무를 등록했습니다.");
    expect(text).toContain("방금 만든 1건 지우기");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("동명이인 규칙을 가져오기 안내에 적어 둔다 (A2-001)", () => {
    render(
      <ScheduleImportPanel clients={clients} workers={workers} holidaySet={new Set()}
        user={ADMIN} validationScope={null} onClose={() => {}} />,
    );
    expect(screen.getByText(/같은 이름이 둘 이상 등록돼 있으면 그 줄은 오류가 됩니다\(동명이인\)/)).toBeTruthy();
  });
});

describe("근무 CSV 가져오기 — 쓰기 계약·일일 한도 판정 (A5-053)", () => {
  const smallCsv = (rows: string[]) => ["날짜,대상자,서비스,지원인력,시작,종료,야간근무,메모", ...rows].join("\n");

  async function selectCsv(container: HTMLElement, text: string) {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([text], "schedules.csv", { type: "text/csv" });
    Object.defineProperty(file, "text", { value: async () => text });
    fireEvent.change(input, { target: { files: [file] } });
  }

  function importPanel() {
    vi.resetAllMocks();
    mocks.save.mockResolvedValue([]);
    return render(
      <ScheduleImportPanel clients={clients} workers={workers} holidaySet={new Set()}
        user={ADMIN} validationScope={null} onClose={vi.fn()} />,
    );
  }

  it("서버 쓰기 계약 필드만 보낸다 — 이름·시간·가산·작성자 없이", async () => {
    const { container } = importPanel();
    mocks.fetchValidation.mockResolvedValue([]);
    await selectCsv(container, smallCsv(["2026-10-05,대상자0,활동지원,지원인력0,22:00,02:00,예,메모"]));
    await waitFor(() => expect(importButton().disabled).toBe(false));

    fireEvent.click(importButton());

    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0][0]).toEqual([{
      date: "2026-10-05", clientId: "c0", service: "활동지원", workerId: "w0", startTime: "22:00", endTime: "02:00",
      isOvernightEnd: true, note: "메모",
    }]);
  });

  it("시니어 일일 3시간은 이미 있는 근무까지 세어 막는다 — 예전 사본은 파일 안의 줄만 셌다", async () => {
    const { container } = importPanel();
    mocks.fetchValidation.mockResolvedValue([{
      id: "am", date: "2026-10-05", clientId: "c1", clientName: "대상자1", service: "시니어", workerId: "w0", workerName: "지원인력0",
      startTime: "09:00", endTime: "11:00", hours: 2, note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    }]);
    await selectCsv(container, smallCsv(["2026-10-05,대상자0,시니어,지원인력0,13:00,15:00,,"]));
    await waitFor(() => expect(importButton().disabled).toBe(false));

    fireEvent.click(importButton());

    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(mocks.error.mock.calls[0][0]).toBe("등록 중 오류가 발생했습니다: 2026-10-05 시니어 일일 3시간 한도를 초과합니다. (줄 2)");
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
