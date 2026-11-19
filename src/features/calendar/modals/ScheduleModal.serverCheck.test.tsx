// @vitest-environment jsdom
// src/features/calendar/modals/ScheduleModal.serverCheck.test.tsx
// 사회복지사 근무 창·끌기의 **저장 전 읽기와 판정 출처**(3-4 3-b · 계획 5.3 · B4 P03) — 실제 편집 API(`createLiveScheduleEditorApi`)로 본다.
// Firestore SDK·로그인 토큰·`fetch`만 대역이다(서비스·api-client·판정은 실제 코드).
//  - 사회복지사: 볼 수 있는 대상자 **전원**의 앞뒤 하루(예전 — `clientId in [볼 수 있는 대상자…]`)를 읽지 않는다. 근무 창은 2인 동시 지원
//    표시를 붙이거나 뗄 때만 저장할 대상자의 그날을 읽고(짝 찾기·표시 풀기 안내), 그 밖의 저장과 끌기는 아무것도 읽지 않는다.
//    판정은 POST /api/schedules/check — 막히면 그 문구로 멈추고 저장을 보내지 않는다.
//    사전 판정이 실패하면(429·5xx·네트워크) 막지 않고 저장을 보낸다(저장 트랜잭션이 최종 판정).
//  - 관리자: 예전 그대로 대상자·근무자 축을 읽어 화면이 판정한다(사전 판정 요청 없음 — 축 조회가 더 싸다).
// 이 파일의 사회복지사 테스트는 옛 코드(넓은 조회 + 화면 판정)에서 실패한다.
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { DragEndEvent } from "@dnd-kit/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Schedule, ScheduleModalState, Worker } from "@/types";

interface Constraint { kind: string; field?: string; op?: string; value?: unknown }

const net = vi.hoisted(() => ({
  queries: [] as Constraint[][],
  rows: [] as Schedule[],
  requests: [] as Array<{ url: string; method: string; body: unknown }>,
  check: { status: 200, body: { ok: true, items: [{ hasWarning: false, dailyLimitExcess: null }] } as unknown },
  user: null as AppUser | null,
  notify: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }),
}));

vi.mock("react-hot-toast", () => ({ default: net.notify }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: net.user }) }));
vi.mock("@/lib/firebase", () => ({ auth: { currentUser: { getIdToken: async () => "tok" } } }));
vi.mock("@/lib/firestore", () => ({ db: {} }));
vi.mock("firebase/firestore", () => {
  const where = (field: string, op: string, value: unknown): Constraint => ({ kind: "where", field, op, value });
  const matches = (row: Record<string, unknown>, c: Constraint) => {
    if (c.kind !== "where") return true;
    const actual = row[c.field!];
    if (c.op === "in") return (c.value as unknown[]).includes(actual);
    if (c.op === "==") return actual === c.value;
    if (c.op === ">=") return String(actual) >= String(c.value);
    if (c.op === "<=") return String(actual) <= String(c.value);
    return true;
  };
  const read = async (q: { constraints: Constraint[] }) => {
    net.queries.push(q.constraints);
    const docs = net.rows.filter((row) => q.constraints.every((c) => matches(row as unknown as Record<string, unknown>, c)));
    return { docs: docs.map(({ id, ...data }) => ({ id, data: () => data })) };
  };
  return {
    collection: (_db: unknown, name: string) => ({ name }),
    query: (_ref: unknown, ...constraints: Constraint[]) => ({ constraints }),
    where,
    orderBy: (field: string) => ({ kind: "orderBy", field }),
    onSnapshot: () => () => {},
    getDocs: read,
    getDocsFromServer: read,
    doc: vi.fn(), documentId: vi.fn(), limit: vi.fn(), getCountFromServer: vi.fn(), getDoc: vi.fn(),
  };
});
vi.mock("@/services/todo.service", () => ({ saveTodo: vi.fn() }));
vi.mock("@/services/house-coach.service", () => ({ saveHouseCoachShift: vi.fn() }));

import { ScheduleModal } from "./ScheduleModal";
import { useCalendarDrag } from "@/features/calendar/components/useCalendarDrag";

const STAFF: AppUser = {
  uid: "staff-1", loginId: "staff", name: "사회복지사", role: "staff", roles: ["staff"], teams: ["A"],
  email: "staff@center.local", isActive: true, createdAt: "",
};
const ADMIN: AppUser = { ...STAFF, uid: "admin-1", loginId: "admin", name: "관리자", role: "admin", roles: ["admin"], teams: [] };

const DATE = "2026-08-12";
const workers: Worker[] = [
  { id: "w1", name: "인력 1", role: "worker", isActive: true, createdAt: "" },
  { id: "w2", name: "인력 2", role: "worker", isActive: true, createdAt: "" },
];
/** 사회복지사가 볼 수 있는 대상자 12명 — 담당 c01~c11, 팀 c12. 근무를 넣는 대상자는 c01. */
const clients: Client[] = Array.from({ length: 12 }, (_, index) => {
  const id = `c${String(index + 1).padStart(2, "0")}`;
  return {
    id, name: `대상자 ${index + 1}`, isActive: true, createdAt: "",
    assignedStaffIds: index < 11 ? ["w1", "w2", "staff-1", "admin-1"] : ["w1", "w2"], ...(index === 11 && { team: "A" }),
  } as Client;
});

function shift(id: string, over: Partial<Schedule> = {}): Schedule {
  return {
    id, date: DATE, clientId: "c01", clientName: "대상자 1", service: "활동지원", workerId: "w1", workerName: "인력 1",
    startTime: "09:00", endTime: "12:00", hours: 3, note: "", createdBy: "admin-1", updatedBy: "admin-1",
    createdAt: "", updatedAt: "", ...over,
  };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  net.queries = [];
  net.rows = [shift("other-day", { date: "2026-08-20" }), shift("c05-shift", { clientId: "c05", workerId: "w2" })];
  net.requests = [];
  net.check = { status: 200, body: { ok: true, items: [{ hasWarning: false, dailyLimitExcess: null }] } };
  net.user = STAFF;
  net.notify.mockClear();
  net.notify.success.mockClear();
  net.notify.error.mockClear();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    net.requests.push({ url, method: init.method ?? "GET", body });
    if (url === "/api/schedules/check") {
      if (net.check.status === 0) throw new TypeError("Failed to fetch");
      return jsonResponse(net.check.status, net.check.body);
    }
    if (url === "/api/schedules") return jsonResponse(200, { success: true, affectedMonths: ["2026-08"] });
    return jsonResponse(404, { error: "not-found" });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const create = (): ScheduleModalState => ({ isOpen: true, mode: "create", date: DATE, data: null, presetClientId: "c01" });

function renderModal(state: ScheduleModalState = create()) {
  const onClose = vi.fn();
  render(<ScheduleModal state={state} clients={clients} workers={workers} holidays={new Set()} allMonthSchedules={[]} onClose={onClose} />);
  return { onClose };
}

const clientIdsQueried = () => net.queries.flatMap((constraints) => constraints
  .filter((c) => c.kind === "where" && c.field === "clientId").map((c) => c.value as string[]));
const workerAxisQueried = () => net.queries.some((constraints) => constraints.some((c) => c.kind === "where" && c.field === "workerId"));
const checkRequests = () => net.requests.filter((request) => request.url === "/api/schedules/check");
const saveRequests = () => net.requests.filter((request) => request.url === "/api/schedules");

async function saveWith(workerId: string, start = "13:00", end = "15:00") {
  fireEvent.change(screen.getByLabelText("지원인력"), { target: { value: workerId } });
  fireEvent.change(screen.getByLabelText("시작"), { target: { value: start } });
  fireEvent.change(screen.getByLabelText("종료"), { target: { value: end } });
  fireEvent.click(await screen.findByRole("button", { name: "저장" }));
}

describe("사회복지사 근무 창 — 서버 사전 판정", () => {
  it("볼 수 있는 대상자 12명을 읽지 않는다 — 2인 표시가 없으면 화면은 아무것도 읽지 않고, 판정은 /api/schedules/check", async () => {
    const { onClose } = renderModal();
    await saveWith("w1");

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(net.queries).toEqual([]);
    expect(checkRequests()).toEqual([{
      url: "/api/schedules/check", method: "POST",
      body: { items: [{ date: DATE, clientId: "c01", service: "활동지원", workerId: "w1", startTime: "13:00", endTime: "15:00", note: "" }] },
    }]);
    expect(saveRequests()).toHaveLength(1);
    expect(net.notify.success).toHaveBeenCalledWith("근무가 추가됐습니다.");
  });

  it("사전 판정이 막으면(담당 밖 근무와 겹침) 그 문구로 멈추고 저장을 보내지 않는다 — 시각만 보인다", async () => {
    net.check = {
      status: 200,
      body: { ok: false, index: 0, failure: { code: "schedule-overlap", axis: "worker", message: "지원인력이 13:30~16:00에 이미 배정되어 있습니다." } },
    };
    const { onClose } = renderModal();
    await saveWith("w1");

    expect((await screen.findByRole("alert")).textContent).toContain("지원인력이 13:30~16:00에 이미 배정되어 있습니다.");
    expect(saveRequests()).toEqual([]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("소프트 일일 한도는 사전 판정의 시간 수로 근무 창과 같은 경고를 띄우고 저장한다", async () => {
    net.check = { status: 200, body: { ok: true, items: [{ hasWarning: true, dailyLimitExcess: { limitHours: 12, usedHours: 10, addedHours: 2 } }] } };
    const { onClose } = renderModal();
    await saveWith("w1");

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(net.notify).toHaveBeenCalledWith("일일 12시간을 초과합니다. (현재 10시간 + 신규 2.0시간)", { icon: "⚠️" });
  });

  it.each([
    ["429 레이트리밋", 429, { error: "rate-limit-exceeded" }],
    ["500 서버 오류", 500, { error: "Internal server error" }],
    ["네트워크 끊김", 0, null],
    ["모르는 응답", 200, { ok: false, index: 0, failure: { code: "new-rule" } }],
  ])("사전 판정이 실패하면(%s) 막지 않고 저장을 보낸다 — 저장 트랜잭션이 최종 판정", async (_label, status, body) => {
    net.check = { status, body };
    const { onClose } = renderModal();
    await saveWith("w1");

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(checkRequests()).toHaveLength(1);
    expect(saveRequests()).toHaveLength(1);
  });

  it("2인 동시 지원 — 저장할 대상자 c01의 그날 ±1일만 읽어 짝을 찾고, 짝을 먼저 넣은 묶음으로 판정·저장한다", async () => {
    net.rows.push(shift("mate", { workerId: "w2", workerName: "인력 2", startTime: "13:00", endTime: "15:00" }));
    net.check = { status: 200, body: { ok: true, items: [{ hasWarning: false, dailyLimitExcess: null }, { hasWarning: false, dailyLimitExcess: null }] } };
    const { onClose } = renderModal();
    fireEvent.click(screen.getByRole("checkbox", { name: "2인 동시 지원 (예외)" }));
    await saveWith("w1");

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(clientIdsQueried()).toEqual([["c01"]]);
    expect(net.queries[0]).toEqual(expect.arrayContaining([
      { kind: "where", field: "date", op: ">=", value: "2026-08-11" }, { kind: "where", field: "date", op: "<=", value: "2026-08-13" },
    ]));
    expect(workerAxisQueried()).toBe(false);
    const [checked] = checkRequests();
    expect((checked.body as { items: Array<{ id?: string; pairSupport?: boolean }> }).items.map((entry) => [entry.id, entry.pairSupport]))
      .toEqual([["mate", true], [undefined, true]]);
    expect((saveRequests()[0].body as { items: Array<{ id?: string }> }).items.map((entry) => entry.id)).toEqual(["mate", undefined]);
  });
  it("2인 표시를 떼는 수정 — 그날 c01만 읽고, 표시된 짝과 겹친다는 판정이면 근무 창과 같은 '먼저 할 일' 문구", async () => {
    const me = shift("me", { startTime: "13:00", endTime: "15:00", pairSupport: true });
    net.rows.push(me, shift("mate", { workerId: "w2", workerName: "인력 2", startTime: "13:00", endTime: "15:00", pairSupport: true }));
    net.check = {
      status: 200,
      body: { ok: false, index: 0, failure: { code: "schedule-overlap", axis: "client", message: "대상자가 13:00~15:00에 이미 다른 근무가 있습니다. (활동지원)" } },
    };
    const { onClose } = renderModal({ isOpen: true, mode: "edit", date: DATE, data: me });
    fireEvent.click(screen.getByRole("checkbox", { name: "2인 동시 지원 (예외)" }));
    fireEvent.click(await screen.findByRole("button", { name: "저장" }));

    expect((await screen.findByRole("alert")).textContent)
      .toContain("2인 동시 지원을 풀려면 함께 지원하는 근무의 시간을 먼저 바꾸거나 삭제하세요.");
    expect(clientIdsQueried()).toEqual([["c01"]]);
    expect((checkRequests()[0].body as { items: Array<{ id?: string; pairSupport?: boolean }> }).items)
      .toEqual([expect.objectContaining({ id: "me" })]);
    expect((checkRequests()[0].body as { items: Array<{ pairSupport?: boolean }> }).items[0].pairSupport).toBeUndefined();
    expect(saveRequests()).toEqual([]);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("관리자 근무 창 — 예전 그대로 화면 판정", () => {
  it("대상자·근무자 축을 읽고 사전 판정 요청은 없다", async () => {
    net.user = ADMIN;
    const { onClose } = renderModal();
    await saveWith("w1");

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(clientIdsQueried()).toEqual([["c01"]]);
    expect(workerAxisQueried()).toBe(true);
    expect(checkRequests()).toEqual([]);
  });
});

describe("사회복지사 끌기 — 읽지 않고 서버 사전 판정", () => {
  function drag(user: AppUser, item: Schedule, targetDate: string, copy = false) {
    const { result } = renderHook(() => useCalendarDrag({
      user, canWriteSelectedClient: true, canEditCoach: false, copyMode: copy, holidaySet: new Set(), clients, workers,
    }));
    const event = {
      active: { data: { current: { type: "schedule", item, sourceDate: item.date } } },
      over: { data: { current: { date: targetDate } } },
    } as unknown as DragEndEvent;
    return act(() => result.current.handleDragEnd(event));
  }

  it("이동: Firestore를 읽지 않고 옮길 근무(같은 id)를 사전 판정한 뒤 저장한다", async () => {
    await drag(STAFF, shift("s1"), "2026-08-14");

    expect(net.queries).toEqual([]);
    expect(checkRequests().map((request) => request.body)).toEqual([{
      items: [{ date: "2026-08-14", clientId: "c01", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "", id: "s1" }],
    }]);
    expect(saveRequests()).toHaveLength(1);
    expect(net.notify.success).toHaveBeenCalledWith("이동됐습니다.");
  });

  it("복사(돌봄코치)도 연간 누계를 화면이 읽지 않는다 — 막히면 근무 창과 같은 문구로 멈춘다", async () => {
    net.check = { status: 200, body: { ok: false, index: 0, failure: { code: "annual-limit-exceeded", limitHours: 240, remainingHours: 1 } } };
    await drag(STAFF, shift("s1", { service: "돌봄코치" }), "2026-08-14", true);

    expect(net.queries).toEqual([]);
    expect(net.notify.error).toHaveBeenCalledWith("연간 한도 240시간을 초과합니다. (남은 시간 1.0시간)");
    expect(saveRequests()).toEqual([]);
  });

  it("관리자 끌기는 예전 그대로 축 조회 + 화면 판정", async () => {
    await drag(ADMIN, shift("s1"), "2026-08-14");

    expect(workerAxisQueried()).toBe(true);
    expect(checkRequests()).toEqual([]);
    expect(saveRequests()).toHaveLength(1);
  });
});
