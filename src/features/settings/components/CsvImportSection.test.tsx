// src/features/settings/components/CsvImportSection.test.tsx
// @vitest-environment jsdom
// 관리 화면 세 곳(계정·대상자·패턴)의 'CSV 일괄 등록' 접힘 블록 — 처음엔 접혀 있고, 펼치면 템플릿 다운로드·파일 선택,
// 파일을 고르면 "N개 ○○ 준비됨:" 미리보기와 일괄 등록·취소 단추가 나온다. 취소하면 미리보기가 사라진다.
// 세 화면이 같은 블록을 복사해 두던 것을 한 벌로 묶기 전 동작을 화면 단위로 고정한다(A6-074).
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Worker } from "@/types";

const services = vi.hoisted(() => ({
  saveClientsBatch: vi.fn(async () => {}),
  createAccount: vi.fn(async () => {}),
  savePattern: vi.fn(async () => {}),
}));
const auth = vi.hoisted(() => ({ user: null as AppUser | null }));

const ADMIN: AppUser = {
  uid: "admin-1", loginId: "admin1", name: "관리자", role: "admin", roles: ["admin"],
  email: "admin1@center.local", isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
};
const CLIENT = { id: "c1", name: "김영희", assignedStaffIds: ["w1"], isActive: true } as Client;
const WORKER = { id: "w1", name: "박철수", role: "worker", roles: ["worker"], isActive: true, createdAt: "" } as Worker;

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: auth.user, isAdmin: () => true }),
}));
vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("react-hot-toast", () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/services/client.service", () => ({
  subscribeClientsForUser: (_user: unknown, cb: (clients: Client[]) => void) => { cb([CLIENT]); return () => {}; },
  subscribeInactiveClients: () => () => {},
  subscribeClients: () => () => {},
  saveClient: vi.fn(async () => {}),
  hardDeleteClient: vi.fn(async () => {}),
  deleteClient: vi.fn(async () => {}),
  saveClientsBatch: services.saveClientsBatch,
}));
vi.mock("@/services/user.service", () => ({
  subscribeStaffAndWorkers: (cb: (users: AppUser[]) => void) => { cb([]); return () => {}; },
  subscribeAllUsers: (cb: (users: AppUser[]) => void) => { cb([]); return () => {}; },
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
vi.mock("@/services/pattern.service", () => ({
  subscribePatterns: (cb: (patterns: unknown[]) => void) => { cb([]); return () => {}; },
  togglePatternActive: vi.fn(async () => {}),
  savePattern: services.savePattern,
}));

import { AccountList } from "@/features/settings/components/AccountList";
import { ClientList } from "@/features/settings/components/ClientList";
import { PatternList } from "@/features/settings/components/PatternList";

interface Download { name: string; blob: Blob }
let downloads: Download[];
beforeEach(() => {
  vi.clearAllMocks();
  auth.user = ADMIN;
  downloads = [];
  let lastBlob: Blob | null = null;
  URL.createObjectURL = vi.fn((blob: Blob) => { lastBlob = blob; return "blob:template"; });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ name: this.download, blob: lastBlob! });
  });
});
afterEach(() => vi.restoreAllMocks());

const toggle = () => screen.getByRole("button", { name: "CSV 일괄 등록" });

async function chooseFile(text: string, input = document.querySelector('input[type="file"]') as HTMLInputElement) {
  const file = new File([text], "upload.csv", { type: "text/csv" });
  Object.defineProperty(file, "text", { value: async () => text });
  await act(async () => { fireEvent.change(input, { target: { files: [file] } }); });
}

const SCREENS = [
  {
    name: "계정",
    render: () => render(<AccountList />),
    template: "account_template.csv",
    csv: "이름,아이디,비밀번호,역할\n홍길동,hong1,pass1234,지원인력",
    ready: "1개 계정 준비됨:",
    previewText: "hong1",
    imported: () => services.createAccount,
  },
  {
    name: "대상자",
    render: () => render(<ClientList />),
    template: "client_template.csv",
    csv: "이름\n새대상자",
    ready: "1개 대상자 준비됨:",
    previewText: "새대상자",
    imported: () => services.saveClientsBatch,
  },
  {
    name: "패턴",
    render: () => render(<PatternList />),
    template: "pattern_template.csv",
    csv: "대상자,요일,서비스,지원인력,시작,종료,공휴일제외,야간근무\n김영희,월,활동지원,박철수,09:00,12:00,아니오,아니오",
    ready: "1개 패턴 준비됨:",
    previewText: "09:00~12:00",
    imported: () => services.savePattern,
  },
] as const;

describe.each(SCREENS)("$name 화면 'CSV 일괄 등록' 블록", (screenCase) => {
  it("처음엔 접혀 있고 누르면 펼쳐진다", () => {
    screenCase.render();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "템플릿 다운로드" })).toBeNull();
    fireEvent.click(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: "템플릿 다운로드" })).toBeTruthy();
    fireEvent.click(toggle());
    expect(screen.queryByRole("button", { name: "템플릿 다운로드" })).toBeNull();
  });

  it("템플릿은 화면별 파일 이름으로 내려받는다", () => {
    screenCase.render();
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole("button", { name: "템플릿 다운로드" }));
    expect(downloads.map((d) => d.name)).toEqual([screenCase.template]);
    expect(downloads[0].blob.type).toBe("text/csv;charset=utf-8;");
  });

  // 대상자·패턴 템플릿은 임시 주소를 돌려주지 않았다(A6-074) — 내려받기 한 곳(downloadTextFile)으로 모으며 고쳤다.
  it("템플릿을 내려받은 뒤 임시 주소(blob URL)를 돌려준다", () => {
    screenCase.render();
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole("button", { name: "템플릿 다운로드" }));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:template");
  });

  it("파일을 고르면 미리보기·일괄 등록·취소가 나오고, 취소하면 사라진다", async () => {
    screenCase.render();
    fireEvent.click(toggle());
    await chooseFile(screenCase.csv);
    expect(screen.getByText(screenCase.ready)).toBeTruthy();
    expect(screen.getByText(screenCase.previewText)).toBeTruthy();
    expect(screen.getByRole("button", { name: "일괄 등록" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByText(screenCase.ready)).toBeNull();
    expect(screen.queryByRole("button", { name: "일괄 등록" })).toBeNull();
  });

  it("일괄 등록을 누르면 저장하고 미리보기를 비운다", async () => {
    screenCase.render();
    fireEvent.click(toggle());
    await chooseFile(screenCase.csv);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "일괄 등록" })); });
    await waitFor(() => expect(screenCase.imported()).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(screenCase.ready)).toBeNull());
  });

  // 등록을 마치면 이 블록의 파일 입력만 비운다. 계정 화면은 `document.querySelector('input[type="file"]')`로 찾아
  // 문서의 **첫** 파일 입력을 비웠다 — 앞에 다른 파일 입력이 있으면 엉뚱한 칸이 비고 CSV 칸은 파일이 남았다(3-1 리뷰).
  it("일괄 등록 뒤 이 블록의 파일 입력을 비우고, 화면의 다른 파일 입력은 건드리지 않는다", async () => {
    const other = document.createElement("input");
    other.type = "file";
    document.body.prepend(other);
    try {
      screenCase.render();
      fireEvent.click(toggle());
      const csvInput = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]')).find((input) => input !== other)!;
      await chooseFile(screenCase.csv, csvInput);
      const csvWrites = recordValueWrites(csvInput);
      const otherWrites = recordValueWrites(other);
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "일괄 등록" })); });
      await waitFor(() => expect(screen.queryByText(screenCase.ready)).toBeNull());
      expect(csvWrites).toEqual([""]);
      expect(otherWrites).toEqual([]);
    } finally {
      other.remove();
    }
  });
});

/** 파일 입력의 value 대입을 기록한다 — jsdom에서는 fireEvent로 고른 파일이 value에 비치지 않아 대입 자체를 본다. */
function recordValueWrites(input: HTMLInputElement): string[] {
  const writes: string[] = [];
  const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
  Object.defineProperty(input, "value", {
    configurable: true,
    get() { return native.get!.call(this); },
    set(value: string) { writes.push(value); native.set!.call(this, value); },
  });
  return writes;
}
