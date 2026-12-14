// src/features/calendar/components/justCreatedSchedules.test.tsx
// @vitest-environment jsdom
// 여러 건 만들기의 끝 안내(설계 D9-02) — 새로 만든 근무가 있을 때만 '방금 만든 N건 지우기'를 붙이고, 누르면 묻고 나서 그 id만 지운다.
// 나눠 지우다 멈추면 몇 건을 지웠는지 말하고, 하나라도 지웠으면 패널이 검증 조회를 다시 읽게 알린다.
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  success: vi.fn(), error: vi.fn(), dismiss: vi.fn(), remove: vi.fn(),
}));
vi.mock("react-hot-toast", () => ({ default: { success: mocks.success, error: mocks.error, dismiss: mocks.dismiss } }));
vi.mock("@/services/schedule.service", () => ({ deleteSchedulesBatch: mocks.remove }));

import { announceCreated, DIRECT_SAVE_NOTICE, DirectSaveNotice, justCreatedDeleteLabel } from "./justCreatedSchedules";

type Render = (t: { id: string }) => ReactElement;

/** 마지막 토스트의 내용을 그려 지우기 단추를 누른다. */
async function clickDelete(show: typeof mocks.success) {
  const content = show.mock.calls.at(-1)![0] as Render;
  render(content({ id: "toast-1" }));
  fireEvent.click(screen.getByRole("button", { name: /방금 만든 \d+건 지우기/ }));
  await vi.waitFor(() => expect(mocks.dismiss).toHaveBeenCalledWith("toast-1"));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.remove.mockResolvedValue(undefined);
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

describe("announceCreated", () => {
  it("새로 만든 근무가 없으면 문구만 — 성공은 기본 길이, 실패는 10초", () => {
    announceCreated("3건을 수정했습니다.", []);
    expect(mocks.success).toHaveBeenCalledWith("3건을 수정했습니다.");
    announceCreated("일부만 저장됐습니다.", [], { failed: true });
    expect(mocks.error).toHaveBeenCalledWith("일부만 저장됐습니다.", { duration: 10_000 });
  });

  it("단추를 누르면 건수를 묻고 그 id만 지운다", async () => {
    const onDeleted = vi.fn();
    announceCreated("2건을 복사했습니다.", ["n1", "n2"], { onDeleted });
    expect(mocks.success.mock.calls[0][1]).toEqual({ duration: 10_000 });
    expect(justCreatedDeleteLabel(2)).toBe("방금 만든 2건 지우기");

    await clickDelete(mocks.success);
    await vi.waitFor(() => expect(mocks.success).toHaveBeenCalledWith("방금 만든 근무 2건을 지웠습니다."));
    expect(window.confirm).toHaveBeenCalledWith("방금 만든 근무 2건을 지웁니다. 다른 근무는 그대로입니다.");
    expect(mocks.remove.mock.calls[0][0]).toEqual(["n1", "n2"]);
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });

  it("물음에 취소하면 지우지 않는다", async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    const onDeleted = vi.fn();
    announceCreated("2건을 복사했습니다.", ["n1", "n2"], { onDeleted });
    await clickDelete(mocks.success);
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("나눠 저장하다 멈춘 안내에도 저장된 것만 지우는 단추가 붙는다", async () => {
    announceCreated("200건 중 먼저 보낸 150건은 저장됐고 …", ["n1"], { failed: true });
    expect(mocks.success).not.toHaveBeenCalled();
    await clickDelete(mocks.error);
    await vi.waitFor(() => expect(mocks.remove).toHaveBeenCalledWith(["n1"], expect.any(Function)));
  });

  it("지우다 멈추면 지운 건수를 말하고, 하나라도 지웠으면 다시 읽게 알린다", async () => {
    mocks.remove.mockImplementation(async (_ids: string[], onProgress: (done: number) => void) => {
      onProgress(150);
      throw new Error("schedule-busy");
    });
    const onDeleted = vi.fn();
    announceCreated("200건을 복사했습니다.", Array.from({ length: 200 }, (_, i) => `n${i}`), { onDeleted });
    await clickDelete(mocks.success);
    await vi.waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(mocks.error.mock.calls[0][0]).toContain("200건 중 150건은 지웠고 나머지는 지우지 못했습니다");
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });

  it("하나도 못 지우면 다시 읽지 않는다", async () => {
    mocks.remove.mockRejectedValue(new Error("schedule-busy"));
    const onDeleted = vi.fn();
    announceCreated("2건을 복사했습니다.", ["n1", "n2"], { onDeleted });
    await clickDelete(mocks.success);
    await vi.waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(mocks.error.mock.calls[0][0]).toMatch(/^지우지 못했습니다: /);
    expect(onDeleted).not.toHaveBeenCalled();
  });
});

describe("DirectSaveNotice", () => {
  it("머리 한 줄 — 만드는 패널은 지우기 단추도 알린다", () => {
    const { unmount } = render(<DirectSaveNotice />);
    expect(screen.getByRole("note").textContent).toContain(DIRECT_SAVE_NOTICE);
    expect(screen.getByRole("note").textContent).toContain("방금 만든 N건 지우기");
    unmount();
    render(<DirectSaveNotice creates={false} />);
    expect(screen.getByRole("note").textContent).not.toContain("지우기");
  });
});
