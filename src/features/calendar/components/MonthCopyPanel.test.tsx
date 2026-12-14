// src/features/calendar/components/MonthCopyPanel.test.tsx
// @vitest-environment jsdom
// 150건을 넘는 지난달 복사는 150건씩 독립 요청으로 나가, 중간 청크가 실패하면 앞 청크만 저장된다(A5-002).
// 이때 ① 몇 건이 저장됐는지 알리고 ② 다시 눌러도 이미 저장된 첫 청크를 또 보내지 않아야 한다
// (예전엔 같은 계획을 다시 보내 첫 청크가 서버 겹침 검사에 걸려 통째로 거부됐다).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Schedule, ScheduleWriteInput } from "@/types";

const mocks = vi.hoisted(() => ({
  todayReads: vi.fn(),
  save: vi.fn(),
  fetchSource: vi.fn(),
  fetchValidation: vi.fn(),
  fetchAnnual: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/services/schedule.service", () => ({ saveSchedulesBatch: mocks.save }));
vi.mock("@/services/schedule-queries.service", () => ({
  fetchClientMonthSchedulesOnce: mocks.fetchSource,
  fetchSchedulesForMonthValidation: mocks.fetchValidation,
  fetchCareCoachAnnualSchedulesForClients: mocks.fetchAnnual,
}));
// 하루 읽기 한도 안내(설계 D7-05)의 오늘 숫자 — 정하지 않으면(모의 초기화 뒤 포함) 못 받은 것(알리지 않는다).
vi.mock("@/services/firestore-usage.service", () => ({
  fetchTodayReads: async () => (await mocks.todayReads()) ?? { status: "unavailable" },
}));
vi.mock("react-hot-toast", () => ({ default: { success: mocks.success, error: mocks.error } }));

import { MonthCopyPanel } from "./MonthCopyPanel";

const TOTAL = 200;
// 대상자·지원인력이 모두 다른 근무 200건 — 서로 겹치지 않는다. 2026-09-07(첫째 월요일) → 2026-10-05.
const clients = Array.from({ length: TOTAL }, (_, i) => ({ id: `c${i}`, name: `대상자${i}`, assignedStaffIds: [], isActive: true, createdAt: "" })) as Client[];
const source: Schedule[] = clients.map((client, i) => ({
  id: `s${i}`, date: "2026-09-07", clientId: client.id, clientName: client.name, service: "활동지원",
  workerId: `w${i}`, workerName: `지원인력${i}`, startTime: "09:00", endTime: "12:00", hours: 3, note: "",
  createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
}));
const ADMIN = { uid: "admin-1", role: "admin", roles: ["admin"] } as AppUser;

/** 서버 쪽 이번 달 근무 — 저장이 성공한 청크만 들어간다. */
let stored: Schedule[] = [];

beforeEach(() => {
  vi.resetAllMocks();
  stored = [];
  mocks.fetchSource.mockResolvedValue(source);
  mocks.fetchValidation.mockImplementation(async () => [...stored]);
  mocks.fetchAnnual.mockResolvedValue([]);
  // 첫 요청: 첫 청크(150건)만 저장되고 둘째 청크에서 실패. 둘째 요청: 성공.
  mocks.save.mockImplementationOnce(async (items: ScheduleWriteInput[], onProgress?: (done: number, total: number, saved: readonly ScheduleWriteInput[], createdIds: readonly string[]) => void) => {
    stored.push(...items.slice(0, 150).map((item, i) => ({ ...item, id: `saved-${i}`, hours: 3 } as Schedule)));
    onProgress?.(150, items.length, items.slice(0, 150), ["saved-id-1"]);
    throw new Error("schedule-rate-limit-exceeded");
  });
  mocks.save.mockResolvedValue([]);
});

function panel() {
  const onClose = vi.fn();
  render(
    <MonthCopyPanel
      year={2026} month={10} holidaySet={new Set()} clients={clients}
      selectedClientIds={clients.map((client) => client.id)} filterWorkers={[]} filterServices={[]}
      user={ADMIN} validationScope={null} onClose={onClose}
    />,
  );
  return { onClose };
}

const copyButton = () => screen.getByRole("button", { name: "복사" }) as HTMLButtonElement;

/** 토스트 내용의 글자 — 지우기 단추가 붙은 안내는 그려서 읽는다(단추 이름도 들어간다). */
function toastText(content: unknown): string {
  if (typeof content === "string") return content;
  const { container, unmount } = render((content as (t: { id: string }) => ReactElement)({ id: "t" }));
  const text = container.textContent ?? "";
  unmount();
  return text;
}

describe("지난달 복사 — 150건 초과 부분 반영 (A5-002)", () => {
  it("적용 전에 나눠 저장한다고 알린다", async () => {
    panel();
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    expect(screen.getByText(/200건을 150건씩 2번에 나눠 저장합니다/)).toBeTruthy();
    // 서비스와 같은 계획으로 실제 청크 구성을 셈한다(B4-001 리뷰 반영) — 같은 날 대상자 200명은 대상자별로 모아도 청크가 같아 날짜순 그대로이고,
    // 첫 청크(대상자·인력 150명)는 쓰기 상한(480)을 넘는다 — 서버가 거부하기 전에 대상자를 나누라고 알린다.
    expect(screen.getByText(/\(날짜순으로\)/)).toBeTruthy();
    expect(screen.getByText(/1번째 묶음에 대상자·지원인력이 많아 한 번에 저장할 수 있는 양을 넘어 거부될 수 있습니다/)).toBeTruthy();
  });

  it("둘째 청크가 실패하면 저장된 건수를 알리고, 다시 누르면 첫 청크를 또 보내지 않는다", async () => {
    const { onClose } = panel();
    await waitFor(() => expect(copyButton().disabled).toBe(false));

    fireEvent.click(copyButton());

    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(toastText(mocks.error.mock.calls[0][0])).toContain("200건 중 먼저 보낸 150건은 저장됐고 나머지 50건은 저장되지 않았습니다");
    // 저장된 청크의 근무만 지우는 단추가 붙는다(설계 D9-02 — 서비스가 알려 준 id).
    expect(toastText(mocks.error.mock.calls[0][0])).toContain("방금 만든 1건 지우기");
    expect(onClose).not.toHaveBeenCalled();
    // 검증 조회를 다시 돌려 계획을 새로 만든다 — 저장된 150건은 겹침으로 빠진다.
    await waitFor(() => expect(mocks.fetchValidation).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(copyButton().disabled).toBe(false));

    fireEvent.click(copyButton());

    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    // 보내는 순서를 고르는 셈에 화면이 든 기존 근무(지난달 원본 + 대상 월 검증 조회)를 넘긴다.
    expect(mocks.save.mock.calls[0][2]).toEqual(source);
    expect(mocks.save.mock.calls[1][2]).toEqual([...source, ...stored]);
    const firstChunkClients = new Set(mocks.save.mock.calls[0][0].slice(0, 150).map((item: ScheduleWriteInput) => item.clientId));
    const retried: ScheduleWriteInput[] = mocks.save.mock.calls[1][0];
    expect(retried).toHaveLength(50);
    expect(retried.filter((item) => firstChunkClients.has(item.clientId))).toEqual([]);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});

describe("지난달 복사 — 하루 읽기 한도 안내 (설계 D7-05)", () => {
  it("오늘 쓴 읽기 + 이 작업 예상이 한도를 넘을 것 같으면 '여러 날에' 안내를 띄우되 막지 않는다", async () => {
    mocks.todayReads.mockResolvedValue({ status: "ok", reads: 49_900, fetchedAt: "2026-11-24T20:00:00.000Z", nextReset: "2026-11-25T08:00:00.000Z" });
    panel();
    await waitFor(() => expect(screen.getByText(/대상자를 나눠 여러 날에 하세요/)).toBeTruthy());
    expect(screen.getByText(/오늘 이미 쓴 49,900건\(몇 분 늦은 숫자\)/).textContent).toContain("17:00까지");
    expect(copyButton().disabled).toBe(false);
    expect(mocks.todayReads).toHaveBeenCalledTimes(1);
  });

  it("여유가 있거나 숫자를 못 받으면 알리지 않는다", async () => {
    mocks.todayReads.mockResolvedValue({ status: "ok", reads: 1_000, fetchedAt: "2026-11-24T20:00:00.000Z", nextReset: "2026-11-25T08:00:00.000Z" });
    panel();
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    await waitFor(() => expect(mocks.todayReads).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/여러 날에 하세요/)).toBeNull();
  });
});

describe("지난달 복사 — 바로 저장 안내와 '방금 만든 N건 지우기' (설계 D9-02)", () => {
  it("머리에 실제 근무에 바로 저장한다고 적고, 끝 안내에 만든 근무를 지우는 단추를 붙인다", async () => {
    mocks.save.mockReset();
    mocks.save.mockResolvedValue(["n1", "n2", "n3"]);
    const { onClose } = panel();
    expect(screen.getByRole("note").textContent).toContain("실제 근무에 바로 저장합니다.");
    await waitFor(() => expect(copyButton().disabled).toBe(false));

    fireEvent.click(copyButton());

    await waitFor(() => expect(mocks.success).toHaveBeenCalledTimes(1));
    const text = toastText(mocks.success.mock.calls[0][0]);
    expect(text).toContain("200건을 복사했습니다.");
    expect(text).toContain("방금 만든 3건 지우기");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("지난달 복사 — 원본 읽기 (B4-001)", () => {
  it("지난달 원본은 대상자-월 서버 캐시로 한 번 받는다 — 고른 대상자 ∩ 볼 수 있는 대상자, 원본 쿼리는 쓰지 않는다", async () => {
    vi.resetAllMocks();
    mocks.fetchSource.mockResolvedValue(source.slice(0, 2));
    mocks.fetchValidation.mockResolvedValue([]);
    render(
      <MonthCopyPanel
        year={2026} month={1} holidaySet={new Set()} clients={clients.slice(0, 3)}
        selectedClientIds={["c0", "c1", "c2"]} filterWorkers={[]} filterServices={[]}
        user={{ uid: "staff-1", role: "staff", roles: ["staff"] } as AppUser} validationScope={["c1", "c2", "c9"]} onClose={vi.fn()}
      />,
    );
    await waitFor(() => expect(mocks.fetchValidation).toHaveBeenCalledTimes(1));
    // 1월의 지난달은 전년 12월이다.
    expect(mocks.fetchSource).toHaveBeenCalledWith(2025, 12, ["c1", "c2"]);
  });
});

describe("지난달 복사 — 돌봄코치 연간 한도 (B1-006)", () => {
  // 2025-12 → 2026-01 복사. 둘째 주 월요일(2025-12-08) 09:00~13:00(3.5h)이 2026-01-12로 간다.
  const careClient = { id: "cc", name: "돌봄 대상자", assignedStaffIds: ["cw"], isActive: true, createdAt: "" } as Client;
  const careSource: Schedule = {
    id: "care-src", date: "2025-12-08", clientId: "cc", clientName: "돌봄 대상자", service: "돌봄코치",
    workerId: "cw", workerName: "돌봄 인력", startTime: "09:00", endTime: "13:00", hours: 3.5, note: "",
    createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
  };
  // 전년 12/31 22:00~06:00(7.5h) — 2026년 귀속은 자정 뒤 5.62h. 연간 조회가 전년 12/31부터 읽는 이유다.
  const yearEndNight: Schedule = {
    ...careSource, id: "night", date: "2025-12-31", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, hours: 7.5,
  };

  function carePanel(limit: number) {
    vi.resetAllMocks();
    mocks.fetchSource.mockResolvedValue([careSource]);
    mocks.fetchValidation.mockResolvedValue([]);
    mocks.save.mockResolvedValue([]);
    render(
      <MonthCopyPanel
        year={2026} month={1} holidaySet={new Set()} clients={[{ ...careClient, 돌봄코치AnnualLimit: limit }]}
        selectedClientIds={["cc"]} filterWorkers={[]} filterServices={[]}
        user={ADMIN} validationScope={null} onClose={vi.fn()}
      />,
    );
  }

  it("한도 안이면 복사한다 — 연간 조회는 대상 연도로 관여 대상자만", async () => {
    carePanel(7);
    mocks.fetchAnnual.mockResolvedValue([{ ...careSource, id: "used", date: "2026-01-05", hours: 3 }]);
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    fireEvent.click(copyButton());
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.fetchAnnual).toHaveBeenCalledWith(2026, ["cc"]);
  });

  it("넘으면 저장하지 않는다", async () => {
    carePanel(6);
    mocks.fetchAnnual.mockResolvedValue([{ ...careSource, id: "used", date: "2026-01-05", hours: 3 }]);
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    fireEvent.click(copyButton());
    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(mocks.error.mock.calls[0][0]).toBe("복사 중 오류가 발생했습니다: 돌봄 대상자 돌봄코치 연간 6시간 한도를 초과합니다.");
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("전년 12/31 야간 근무의 1/1 이후 구간도 그 해 누계에 넣는다(서버 판정과 같다)", async () => {
    // 5.62h + 3.5h = 9.12h > 8h — 서버는 거부한다. 예전에는 시작일 연도로만 세어(0h) 복사를 보냈다.
    carePanel(8);
    mocks.fetchAnnual.mockResolvedValue([yearEndNight]);
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    fireEvent.click(copyButton());
    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(mocks.error.mock.calls[0][0]).toBe("복사 중 오류가 발생했습니다: 돌봄 대상자 돌봄코치 연간 8시간 한도를 초과합니다.");
    expect(mocks.save).not.toHaveBeenCalled();
  });
});

describe("지난달 복사 — 쓰기 계약·일일 한도 판정 (A5-053 · A5-003)", () => {
  // 2026-09-07(첫째 월요일) → 2026-10-05.
  const vacantSenior: Schedule = {
    id: "vs", date: "2026-09-07", clientId: "c0", clientName: "대상자0", service: "시니어", workerId: "vacant", workerName: "공백",
    startTime: "13:00", endTime: "15:00", hours: 2, note: "메모", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
  };

  function copyPanel(source: Schedule[], existing: Schedule[]) {
    vi.resetAllMocks();
    mocks.fetchSource.mockResolvedValue(source);
    mocks.fetchValidation.mockResolvedValue(existing);
    mocks.fetchAnnual.mockResolvedValue([]);
    mocks.save.mockResolvedValue([]);
    render(
      <MonthCopyPanel
        year={2026} month={10} holidaySet={new Set()} clients={clients.slice(0, 2)}
        selectedClientIds={["c0"]} filterWorkers={[]} filterServices={[]}
        user={ADMIN} validationScope={null} onClose={vi.fn()}
      />,
    );
  }

  it("서버 쓰기 계약 필드만 보낸다 — 이름·시간·작성자·2인 표시 없이", async () => {
    copyPanel([{ ...vacantSenior, workerId: "w0", workerName: "지원인력0", pairSupport: true, bonusHours: 1 }], []);
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    fireEvent.click(copyButton());
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0][0]).toEqual([{
      date: "2026-10-05", clientId: "c0", service: "시니어", workerId: "w0", startTime: "13:00", endTime: "15:00", note: "메모",
    }]);
  });

  it("공백 시니어는 다른 대상자의 공백 시간과 합산하지 않는다 — 서버가 공백의 일일 한도를 보지 않는다", async () => {
    const otherVacant = { ...vacantSenior, id: "ov", date: "2026-10-05", clientId: "c1", startTime: "09:00", endTime: "11:00" };
    copyPanel([vacantSenior], [otherVacant]);
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    fireEvent.click(copyButton());
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it("실제 인력의 시니어는 일일 3시간을 넘으면 막는다", async () => {
    const morning = { ...vacantSenior, id: "am", date: "2026-10-05", clientId: "c1", workerId: "w0", startTime: "09:00", endTime: "11:00" };
    copyPanel([{ ...vacantSenior, workerId: "w0" }], [morning]);
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    fireEvent.click(copyButton());
    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(mocks.error.mock.calls[0][0]).toBe("복사 중 오류가 발생했습니다: 2026-10-05 시니어 일일 3시간 한도를 초과합니다.");
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
