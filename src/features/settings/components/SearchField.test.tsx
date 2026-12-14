// src/features/settings/components/SearchField.test.tsx
// @vitest-environment jsdom
// 관리 화면 목록의 이름 검색 칸(계정·대상자) — 돋보기 아이콘, 접근성 이름·안내, 입력하면 목록을 좁히고
// 검색어가 있을 때만 '검색어 지우기'(×)가 나와 누르면 비운다. 두 화면이 같은 칸을 복사해 두던 것을 묶기 전 동작을 고정한다(A6-074).
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Worker } from "@/types";

const services = vi.hoisted(() => ({
  saveClientsBatch: vi.fn(async () => {}),
  createAccount: vi.fn(async () => {}),
}));
const auth = vi.hoisted(() => ({ user: null as AppUser | null }));

const ADMIN: AppUser = {
  uid: "admin-1", loginId: "admin1", name: "관리자", role: "admin", roles: ["admin"],
  email: "admin1@center.local", isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
};
const CLIENT = { id: "c1", name: "김영희", assignedStaffIds: ["w1"], isActive: true } as Client;
const CLIENT2 = { id: "c2", name: "박서준", assignedStaffIds: ["w1"], isActive: true } as Client;
const WORKER = { id: "w1", name: "박철수", role: "worker", roles: ["worker"], isActive: true, createdAt: "" } as Worker;

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: auth.user, isAdmin: () => true }),
}));
vi.mock("react-hot-toast", () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/services/client.service", () => ({
  subscribeClientsForUser: (_user: unknown, cb: (clients: Client[]) => void) => { cb([CLIENT, CLIENT2]); return () => {}; },
  subscribeInactiveClients: () => () => {},
  subscribeClients: () => () => {},
  saveClient: vi.fn(async () => {}),
  hardDeleteClient: vi.fn(async () => {}),
  deleteClient: vi.fn(async () => {}),
  saveClientsBatch: services.saveClientsBatch,
}));
vi.mock("@/services/user.service", () => ({
  subscribeStaffAndWorkers: (cb: (users: AppUser[]) => void) => { cb([]); return () => {}; },
  subscribeAllUsers: (cb: (users: AppUser[]) => void) => { cb([ADMIN, { ...ADMIN, uid: "w9", loginId: "parkw", name: "박지원", role: "worker", roles: ["worker"] }]); return () => {}; },
}));
vi.mock("@/services/worker-directory.service", () => ({
  subscribeWorkers: (cb: (workers: Worker[]) => void) => { cb([WORKER]); return () => {}; },
}));
// 대상자 비활성화 확인 창의 정리 서비스는 근무·할 일 서비스(Firebase)를 끌어와 대신한다.
vi.mock("@/services/client-cleanup.service", () => ({ countClientFollowUps: vi.fn(), cleanUpClientFollowUps: vi.fn(), ClientCleanupError: Error }));
// 대상자 편집의 자정 분할 다시 계산 알림이 부르는 서비스(Firebase를 끌어온다).
vi.mock("@/services/scheduleRecalc.service", () => ({ previewScheduleRecalc: vi.fn(), applyScheduleRecalc: vi.fn() }));
// 계정 확인 창의 건수·남은 키 서비스는 Firestore를 끌어와 대신한다.
vi.mock("@/services/account-followups.service", () => ({ countAccountFollowUps: vi.fn(), loadAccountLeftovers: vi.fn(), clearAccountLeftovers: vi.fn() }));
vi.mock("@/services/team-config.service", () => ({
  subscribeTeamConfig: () => () => {},
  saveTeamConfig: vi.fn(async () => {}),
}));
vi.mock("@/services/account.service", () => ({
  createAccount: services.createAccount,
  resetAccountPassword: vi.fn(),
  resolveSignupRequest: vi.fn(),
  toggleUserActive: vi.fn(),
  updateAccount: vi.fn(),
}));

import { AccountList } from "@/features/settings/components/AccountList";
import { ClientList } from "@/features/settings/components/ClientList";

beforeEach(() => {
  vi.clearAllMocks();
  auth.user = ADMIN;
});

const CASES = [
  {
    name: "계정",
    render: () => render(<AccountList />),
    label: "계정 검색 (이름은 초성 검색 가능)",
    placeholder: "이름 또는 아이디 검색 (초성도 가능 — 예: ㄱㅅ)",
    kept: "parkw",
    hidden: "admin1",
  },
  {
    name: "대상자",
    render: () => render(<ClientList />),
    label: "대상자 이름 검색 (초성 검색 가능)",
    placeholder: "이름 검색 (초성도 가능 — 예: ㄱㅅ)",
    kept: "박서준",
    hidden: "김영희",
  },
] as const;

describe.each(CASES)("$name 화면 이름 검색 칸", (c) => {
  it("접근성 이름·안내를 달고, 입력하면 목록을 좁히며 지우기 단추로 비운다", () => {
    c.render();
    const input = screen.getByLabelText(c.label) as HTMLInputElement;
    expect(input.placeholder).toBe(c.placeholder);
    expect(input.className).toContain("has-leading-icon has-trailing-icon");
    expect(screen.queryByRole("button", { name: "검색어 지우기" })).toBeNull();
    expect(screen.queryAllByText(c.hidden).length).toBeGreaterThan(0);

    fireEvent.change(input, { target: { value: "ㅂ" } });
    expect(screen.queryAllByText(c.kept).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(c.hidden)).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "검색어 지우기" }));
    expect(input.value).toBe("");
    expect(screen.queryByRole("button", { name: "검색어 지우기" })).toBeNull();
    expect(screen.queryAllByText(c.hidden).length).toBeGreaterThan(0);
  });
});
