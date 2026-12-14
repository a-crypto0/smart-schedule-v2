// src/features/settings/components/ClientList.test.tsx
// @vitest-environment jsdom
// 대상자 화면은 사회복지사의 기본 관리 화면이라 하루에도 여러 번 열린다. 예전에는 열 때마다
// 활성 지원인력 users 문서(≈150건)를 리스너로 읽었다 — 쓰는 것은 담당 인력 이름뿐이고, 같은
// 정보가 인력 디렉터리 문서 1건에 있다. staff는 디렉터리만, admin은 배정 후보에 사회복지사가
// 있어 users 구독을 유지한다. 아래가 그 분기와 "디렉터리 항목만으로 이름이 그려지는지"를 고정한다.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Worker } from "@/types";

const services = vi.hoisted(() => ({
  subscribeClientsForUser: vi.fn(),
  subscribeInactiveClients: vi.fn(() => () => {}),
  subscribeStaffAndWorkers: vi.fn(),
  subscribeWorkers: vi.fn(),
  saveClient: vi.fn(async () => {}),
  hardDeleteClient: vi.fn(async () => {}),
  deleteClient: vi.fn(async () => {}),
  saveClientsBatch: vi.fn(async () => {}),
  subscribeTeamConfig: vi.fn(() => () => {}),
  saveTeamConfig: vi.fn(async () => {}),
}));
const auth = vi.hoisted(() => ({ user: null as AppUser | null, admin: false }));

// 비활성화 확인 창의 정리 서비스는 근무·할 일 서비스(Firebase)를 끌어와 대신한다.
vi.mock("@/services/client-cleanup.service", () => ({ countClientFollowUps: vi.fn(), cleanUpClientFollowUps: vi.fn(), ClientCleanupError: Error }));
// 대상자 편집의 자정 분할 다시 계산 알림이 부르는 서비스(Firebase를 끌어온다).
vi.mock("@/services/scheduleRecalc.service", () => ({ previewScheduleRecalc: vi.fn(), applyScheduleRecalc: vi.fn() }));
// ⚠️ users 쿼리 구독은 admin용(subscribeStaffAndWorkers)만 둔다 — staff 경로가 다른 users
// 구독을 다시 부르면 "mock에 없는 export" 오류로 이 파일이 깨진다.
vi.mock("@/services/client.service", () => ({
  subscribeClientsForUser: services.subscribeClientsForUser,
  subscribeInactiveClients: services.subscribeInactiveClients,
  saveClient: services.saveClient,
  hardDeleteClient: services.hardDeleteClient,
  deleteClient: services.deleteClient,
  saveClientsBatch: services.saveClientsBatch,
}));
vi.mock("@/services/user.service", () => ({ subscribeStaffAndWorkers: services.subscribeStaffAndWorkers }));
vi.mock("@/services/worker-directory.service", () => ({ subscribeWorkers: services.subscribeWorkers }));
vi.mock("@/services/team-config.service", () => ({
  subscribeTeamConfig: services.subscribeTeamConfig,
  saveTeamConfig: services.saveTeamConfig,
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: auth.user, isAdmin: () => auth.admin }),
}));
vi.mock("react-hot-toast", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));

import { ClientList } from "@/features/settings/components/ClientList";

const appUser = (uid: string, name: string, roles: AppUser["roles"]): AppUser => ({
  uid,
  loginId: uid,
  name,
  role: roles![0],
  roles,
  email: `${uid}@center.local`,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
});

// 디렉터리 항목 → `workerDirectoryToWorkers`가 만드는 모양. loginId·email이 없다.
const directoryWorker = (id: string, name: string, roles: Worker["roles"]): Worker => ({
  id,
  name,
  role: roles![0],
  roles,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
});

const client: Client = {
  id: "client-1",
  name: "홍길동",
  // 사회복지사 본인 + 지원인력 2명(한 명은 주거코치 겸직) + 주거코치 전용 1명
  assignedStaffIds: ["staff-1", "w1", "w2", "coach-1"],
  isActive: true,
} as Client;

beforeEach(() => {
  vi.clearAllMocks();
  services.subscribeClientsForUser.mockImplementation((_user: AppUser | null, cb: (clients: Client[]) => void) => {
    cb([client]);
    return () => {};
  });
  services.subscribeWorkers.mockImplementation((cb: (workers: Worker[]) => void) => {
    cb([
      directoryWorker("w2", "박한나", ["coach", "worker"]),
      directoryWorker("w1", "김가순", ["worker"]),
      directoryWorker("coach-1", "최코치", ["coach"]),
    ]);
    return () => {};
  });
  services.subscribeStaffAndWorkers.mockImplementation((cb: (users: AppUser[]) => void) => {
    cb([
      appUser("staff-1", "이복지", ["staff"]),
      appUser("w1", "김가순", ["worker"]),
      appUser("w2", "박한나", ["coach", "worker"]),
    ]);
    return () => {};
  });
});

describe("ClientList — 담당 인력 목록을 어디서 읽나", () => {
  it("staff는 인력 디렉터리(문서 1건)만 구독하고 users 쿼리 구독은 걸지 않는다", () => {
    auth.user = appUser("staff-1", "이복지", ["staff"]);
    auth.admin = false;

    render(<ClientList />);

    expect(services.subscribeWorkers).toHaveBeenCalledTimes(1);
    expect(services.subscribeStaffAndWorkers).not.toHaveBeenCalled();
  });

  it("staff 화면의 담당 표시는 디렉터리 항목의 지원인력만으로 그린다(예전 users 쿼리와 같은 범위)", () => {
    auth.user = appUser("staff-1", "이복지", ["staff"]);
    auth.admin = false;

    render(<ClientList />);

    // 주거코치 전용(최코치)은 예전에도 빠졌다 — worker 역할 보유자만 배정 대상이다.
    expect(screen.getByText("담당: 김가순, 박한나")).toBeTruthy();
    expect(screen.queryByText(/최코치/)).toBeNull();

    // 펼친 편집기의 담당자 칸도 같은 목록(uid·이름·역할)으로 그려진다.
    fireEvent.click(screen.getByRole("button", { name: "상세 펼치기" }));
    const roleLabel = screen.getByText("지원인력");
    expect(within(roleLabel.parentElement!).getByText("김가순, 박한나")).toBeTruthy();
  });

  it("admin은 배정 후보에 사회복지사가 있어 users 구독을 그대로 쓴다", () => {
    auth.user = appUser("admin-1", "관리자", ["admin"]);
    auth.admin = true;

    render(<ClientList />);

    expect(services.subscribeStaffAndWorkers).toHaveBeenCalledTimes(1);
    expect(services.subscribeWorkers).not.toHaveBeenCalled();
    expect(screen.getByText("담당: 김가순, 박한나, 이복지")).toBeTruthy();
  });
});

describe("ClientList — 비활성 대상자 복구는 확인을 받는다(설계 D4-01)", () => {
  it("확인을 거절하면 저장하지 않고, 받아들이면 활성으로 저장한다", async () => {
    auth.user = appUser("admin-1", "관리자", ["admin"]);
    auth.admin = true;
    services.subscribeInactiveClients.mockImplementation(((cb: (clients: Client[]) => void) => {
      cb([{ id: "c9", name: "박지운", isActive: false, assignedStaffIds: [] } as unknown as Client]);
      return () => {};
    }) as never);
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);

    render(<ClientList />);
    fireEvent.click(screen.getByRole("button", { name: /비활성\(삭제된\) 대상자 보기/ }));
    fireEvent.click(screen.getByRole("button", { name: "복구" }));
    expect(confirmSpy.mock.calls[0][0]).toMatch(/끈 반복 패턴은 꺼진 채로 남습니다/);
    expect(services.saveClient).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "복구" }));
    await vi.waitFor(() => expect(services.saveClient).toHaveBeenCalledWith({ isActive: true }, "c9"));
    confirmSpy.mockRestore();
  });
});
