// @vitest-environment jsdom
// src/features/calendar/components/ScheduleImportPanel.test.tsx
// 150건을 넘는 근무 CSV는 150건씩 독립 요청으로 나간다(A5-002). 중간 청크가 실패하면 몇 건이
// 저장됐는지 알리고, 다시 누르면 저장된 행을 또 보내지 않아야 한다(예전엔 첫 청크가 겹침으로 거부됐다).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, ScheduleWriteInput, Worker } from "@/types";

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  fetchValidation: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/services/schedule.service", () => ({ saveSchedulesBatch: mocks.save }));
vi.mock("@/services/schedule-queries.service", () => ({ fetchSchedulesForRangeValidation: mocks.fetchValidation }));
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
  mocks.save.mockImplementationOnce(async (items: ScheduleWriteInput[], onProgress?: (done: number, total: number) => void) => {
    onProgress?.(150, items.length);
    throw new Error("schedule-rate-limit-exceeded");
  });
  mocks.save.mockResolvedValue(undefined);
});

async function selectFile(container: HTMLElement) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File([csv], "schedules.csv", { type: "text/csv" });
  // jsdom 버전에 따라 File.text()가 없을 수 있어 직접 붙인다.
  Object.defineProperty(file, "text", { value: async () => csv });
  fireEvent.change(input, { target: { files: [file] } });
}

const importButton = () => screen.getByRole("button", { name: "등록" }) as HTMLButtonElement;

describe("근무 CSV 가져오기 — 150건 초과 부분 반영 (A5-002)", () => {
  it("둘째 청크가 실패하면 저장된 건수를 알리고, 다시 누르면 저장된 줄을 또 보내지 않는다", async () => {
    const onClose = vi.fn();
    const { container } = render(
      <ScheduleImportPanel clients={clients} workers={workers} holidaySet={new Set()} userUid="admin-1"
        user={ADMIN} validationScope={null} onClose={onClose} />,
    );
    await selectFile(container);
    await waitFor(() => expect(importButton().disabled).toBe(false));
    expect(screen.getByText(/200건을 150건씩 2번에 나눠 저장합니다/)).toBeTruthy();

    fireEvent.click(importButton());

    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(mocks.error.mock.calls[0][0]).toContain("200건 중 앞 150건은 저장됐고 나머지 50건은 저장되지 않았습니다");
    expect(onClose).not.toHaveBeenCalled();
    // 저장된 150줄은 목록에서 빠진다 — 다시 읽지 않는다(검증 조회는 파일을 고를 때 1회뿐).
    await waitFor(() => expect(screen.getByText(/등록 예정:/).textContent).toContain("50건"));
    expect(mocks.fetchValidation).toHaveBeenCalledTimes(1);

    fireEvent.click(importButton());

    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    const firstChunk = new Set(mocks.save.mock.calls[0][0].slice(0, 150).map((item: ScheduleWriteInput) => item.clientId));
    const retried: ScheduleWriteInput[] = mocks.save.mock.calls[1][0];
    expect(retried).toHaveLength(50);
    expect(retried.filter((item) => firstChunk.has(item.clientId))).toEqual([]);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("동명이인 규칙을 가져오기 안내에 적어 둔다 (A2-001)", () => {
    render(
      <ScheduleImportPanel clients={clients} workers={workers} holidaySet={new Set()} userUid="admin-1"
        user={ADMIN} validationScope={null} onClose={() => {}} />,
    );
    expect(screen.getByText(/같은 이름이 둘 이상 등록돼 있으면 그 줄은 오류가 됩니다\(동명이인\)/)).toBeTruthy();
  });
});
