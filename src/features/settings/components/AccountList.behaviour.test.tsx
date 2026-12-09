// src/features/settings/components/AccountList.behaviour.test.tsx
// @vitest-environment jsdom
// 계정 관리 화면(AccountList)의 배선 — 머리줄 요약, 계정 추가 폼, 역할 필터, 가입 승인 대기, 활성·비활성 목록,
// 비밀번호 재설정 창이 무엇을 그리고 무엇을 보내는가(사용 중지·다시 켜기·역할 빼기는 확인 창을 거친다 — 설계 D4-02). 인라인 폼·창·구역을 각자 컴포넌트로 나누기 **전에** 써서 옛 코드에서
// 통과시킨 특성 테스트다(B1 3-E). I/O(구독·계정 서비스·토스트·클립보드)만 가짜이고, 계정 수정 창은 받은 값만 기록하는 대역이다
// (본문은 EditAccountModal.test.tsx). CSV 블록·검색 칸은 CsvImportSection.test.tsx·SearchField.test.tsx가 맡는다.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, UserRole } from "@/types";

const mocks = await vi.hoisted(async () => {
  const React = await import("react");
  const props: Record<string, unknown>[] = [];
  return {
    props,
    EditAccountModal: (p: Record<string, unknown>) => {
      props.push(p);
      return React.createElement("div", { "data-testid": "EditAccountModal" });
    },
    accounts: [] as AppUser[],
    createAccount: vi.fn(),
    resetAccountPassword: vi.fn(),
    resolveSignupRequest: vi.fn(),
    toggleUserActive: vi.fn(),
    updateAccount: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn() },
    countAccountFollowUps: vi.fn(),
    loadAccountLeftovers: vi.fn(),
    clearAccountLeftovers: vi.fn(),
  };
});

vi.mock("react-hot-toast", () => ({ default: mocks.toast }));
vi.mock("@/services/user.service", () => ({
  subscribeAllUsers: (cb: (users: AppUser[]) => void) => { cb(mocks.accounts); return () => {}; },
}));
vi.mock("@/services/client.service", () => ({ subscribeClients: () => () => {} }));
vi.mock("@/services/account.service", () => ({
  createAccount: mocks.createAccount,
  resetAccountPassword: mocks.resetAccountPassword,
  resolveSignupRequest: mocks.resolveSignupRequest,
  toggleUserActive: mocks.toggleUserActive,
  updateAccount: mocks.updateAccount,
}));
vi.mock("./account/EditAccountModal", () => ({ EditAccountModal: mocks.EditAccountModal }));
vi.mock("@/services/account-followups.service", () => ({
  countAccountFollowUps: mocks.countAccountFollowUps,
  loadAccountLeftovers: mocks.loadAccountLeftovers,
  clearAccountLeftovers: mocks.clearAccountLeftovers,
}));

import { AccountList } from "./AccountList";
import { formatAuditTimestamp } from "./auditLogView";

const account = (uid: string, name: string, roles: UserRole[], extra: Partial<AppUser> = {}): AppUser => ({
  uid, loginId: `${uid}id`, name, role: roles[0], roles, email: `${uid}@center.local`, isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z", ...extra,
});
const ADMIN = account("a1", "관리자", ["admin"], { organizations: ["본부"] });
const STAFF = account("s1", "김복지", ["staff"], { organizations: ["2팀", "본부"] });
const WORKER = account("w1", "박지원", ["worker"], { organizations: ["1팀"] });
const COACH = account("k1", "이코치", ["coach", "worker"]);
const RETIRED = account("w2", "최퇴사", ["worker"], { isActive: false });
const PENDING = account("p1", "신청자", ["worker"], {
  isActive: false, approvalStatus: "pending", createdAt: "2026-11-01T03:00:00.000Z",
});

const pendingSection = () => screen.getByText(/^가입 승인 대기/).parentElement as HTMLElement;
const activeSection = () => screen.getByText(/^활성 계정/).parentElement as HTMLElement;
/** 역할 필터 칩 줄 — 행의 역할 배지와 이름이 같아 칩 줄로 좁힌다. */
const filters = () => within(screen.getByRole("button", { name: "전체" }).parentElement as HTMLElement);
/** 비밀번호 재설정 창 본문. */
const resetDialog = () => within(screen.getByText(/^비밀번호 재설정/).parentElement as HTMLElement);

beforeEach(() => {
  mocks.props.length = 0;
  mocks.accounts = [ADMIN, STAFF, WORKER, COACH, RETIRED, PENDING];
  mocks.countAccountFollowUps.mockReset().mockResolvedValue({});
  mocks.loadAccountLeftovers.mockReset().mockResolvedValue({ weeklyAvailability: false, leaveEntitlementDays: null });
  mocks.clearAccountLeftovers.mockReset().mockResolvedValue(undefined);
  for (const fn of [mocks.createAccount, mocks.resetAccountPassword, mocks.resolveSignupRequest, mocks.toggleUserActive, mocks.updateAccount]) {
    fn.mockReset().mockResolvedValue(undefined);
  }
  mocks.toast.success.mockReset();
  mocks.toast.error.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe("AccountList 머리줄·목록", () => {
  it("요약은 전체 수·활성 수(승인 대기 제외)·승인 대기 수이고, 대기가 없으면 대기를 빼고 쓴다", () => {
    const { unmount } = render(<AccountList />);
    expect(screen.getByText("총 6개 계정 (활성 4명, 승인 대기 1명)")).toBeTruthy();
    unmount();
    mocks.accounts = [ADMIN, RETIRED];
    render(<AccountList />);
    expect(screen.getByText("총 2개 계정 (활성 1명)")).toBeTruthy();
    expect(screen.queryByText(/^가입 승인 대기/)).toBeNull();
  });

  it("활성·비활성 목록은 승인 대기를 빼고 나누어 보인다", () => {
    render(<AccountList />);
    expect(screen.getByText("활성 계정 (4)")).toBeTruthy();
    expect(within(activeSection()).getAllByRole("listitem")).toHaveLength(4);
    const inactive = screen.getByText("비활성 계정 (1)").parentElement as HTMLElement;
    expect(within(inactive).getByText("최퇴사")).toBeTruthy();
    expect(within(activeSection()).queryByText("신청자")).toBeNull();
  });

  it("비활성 계정이 없으면 비활성 구역을 그리지 않는다", () => {
    mocks.accounts = [ADMIN];
    render(<AccountList />);
    expect(screen.queryByText(/^비활성 계정/)).toBeNull();
  });

  it("역할 필터는 '전체'와 네 역할이고, 고르면 활성 목록을 좁혀 '보이는 수 / 전체 활성 수'로 쓴다", () => {
    render(<AccountList />);
    expect(filters().getAllByRole("button").map((b) => b.textContent)).toEqual(["전체", "관리자", "사회복지사", "주거코치", "지원인력"]);
    expect(filters().getByRole("button", { name: "전체" }).className).toContain("bg-primary");
    fireEvent.click(filters().getByRole("button", { name: "지원인력" }));
    expect(filters().getByRole("button", { name: "지원인력" }).className).toContain("bg-primary");
    expect(filters().getByRole("button", { name: "전체" }).className).not.toContain("bg-primary");
    expect(screen.getByText("활성 계정 (2 / 4)")).toBeTruthy();
    expect(within(activeSection()).getByText("박지원")).toBeTruthy();
    expect(within(activeSection()).getByText("이코치")).toBeTruthy();
    // 필터에 걸리는 비활성 계정도 함께 좁힌다.
    expect(screen.getByText("비활성 계정 (1)")).toBeTruthy();
    fireEvent.click(filters().getByRole("button", { name: "관리자" }));
    expect(screen.queryByText(/^비활성 계정/)).toBeNull();
  });

  it("활성 계정이 없으면 '활성 계정이 없습니다.', 찾는 중이면 '검색 결과가 없습니다.'", () => {
    mocks.accounts = [RETIRED];
    const { unmount } = render(<AccountList />);
    expect(screen.getByText("활성 계정이 없습니다.")).toBeTruthy();
    unmount();
    mocks.accounts = [ADMIN];
    render(<AccountList />);
    fireEvent.click(filters().getByRole("button", { name: "주거코치" }));
    expect(screen.getByText("검색 결과가 없습니다.")).toBeTruthy();
  });

  it("활성 계정이 20건을 넘으면 페이지로 나누고 머리말에 쪽수를 쓴다", () => {
    mocks.accounts = Array.from({ length: 21 }, (_, i) => account(`u${i}`, `사람${String(i).padStart(2, "0")}`, ["worker"]));
    render(<AccountList />);
    expect(activeSection().querySelector("h4")!.textContent).toBe("활성 계정 (21)· 1/2 페이지");
    expect(within(activeSection()).getAllByRole("listitem")).toHaveLength(20);
    expect(screen.getByRole("navigation", { name: "활성 계정 목록 페이지" })).toBeTruthy();
  });

  // 스위치는 확인 창을 거친다(설계 D4-02 ①) — 건수를 세어 보이고 '사용 중지'·'다시 켜기'를 눌러야 보낸다.
  it("활성 스위치는 확인 창을 거쳐 반대 상태로 보내고 결과를 알린다", async () => {
    render(<AccountList />);
    fireEvent.click(within(activeSection()).getAllByRole("switch")[0]);
    fireEvent.click(await screen.findByRole("button", { name: "사용 중지" }));
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("사용 중지했습니다."));
    expect(mocks.toggleUserActive).toHaveBeenCalledWith("a1", false);
    const inactive = screen.getByText("비활성 계정 (1)").parentElement as HTMLElement;
    fireEvent.click(within(inactive).getByRole("switch"));
    fireEvent.click(await screen.findByRole("button", { name: "다시 켜기" }));
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("다시 켰습니다."));
    expect(mocks.toggleUserActive).toHaveBeenLastCalledWith("w2", true);
  });

  it("확인 창에서 취소하면 보내지 않는다", async () => {
    render(<AccountList />);
    fireEvent.click(within(activeSection()).getAllByRole("switch")[0]);
    fireEvent.click(await screen.findByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "사용 중지" })).toBeNull());
    expect(mocks.toggleUserActive).not.toHaveBeenCalled();
  });

  it("사용 중지 창은 내일부터의 근무·담당 대상자 건수와 남은 키를 보이고, 고르면 끈 뒤 비운다", async () => {
    mocks.countAccountFollowUps.mockResolvedValue({ schedules: 4, assignedClients: 2 });
    mocks.loadAccountLeftovers.mockResolvedValue({ weeklyAvailability: true, leaveEntitlementDays: null });
    render(<AccountList />);
    const row = within(activeSection()).getByText("박지원").closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("switch"));
    expect(await screen.findByText(/부터의 근무 4건 — 다시 저장할 수 없습니다/)).toBeTruthy();
    expect(screen.getByText(/담당 대상자 2명 — 대상자 화면의 담당자 칸에 '사용 중지'로 보이고/)).toBeTruthy();
    expect(mocks.loadAccountLeftovers).toHaveBeenCalledWith("w1", { availability: true, entitlement: false });
    expect((screen.getByRole("checkbox", { name: /남아 있는 상시 근무 불가 시간도 비웁니다/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "사용 중지" }));
    await waitFor(() => expect(mocks.clearAccountLeftovers).toHaveBeenCalledWith("w1", { availability: true, entitlement: false }));
    expect(mocks.toggleUserActive.mock.invocationCallOrder[0]).toBeLessThan(mocks.clearAccountLeftovers.mock.invocationCallOrder[0]);
  });

  it("사용 중지가 막히면 남은 키를 비우지 않는다", async () => {
    mocks.loadAccountLeftovers.mockResolvedValue({ weeklyAvailability: false, leaveEntitlementDays: 15 });
    mocks.toggleUserActive.mockRejectedValueOnce(new Error("cannot-remove-last-admin"));
    render(<AccountList />);
    fireEvent.click(within(activeSection()).getAllByRole("switch")[0]);
    await screen.findByRole("checkbox", { name: /연차 부여일수\(15일\)도 비웁니다/ });
    fireEvent.click(screen.getByRole("button", { name: "사용 중지" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalled());
    expect(mocks.clearAccountLeftovers).not.toHaveBeenCalled();
  });

  it("역할 배지에서 역할을 빼면 확인 창을 거쳐 저장한다 — 더하기만(주거코치)은 묻지 않는다", async () => {
    render(<AccountList />);
    const row = within(activeSection()).getByText("박지원").closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "지원인력" }));
    fireEvent.click(within(row).getByRole("button", { name: "주거코치" }));
    fireEvent.click(within(row).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(mocks.updateAccount).toHaveBeenCalledWith("w1", { roles: ["worker", "coach"] }));
    expect(mocks.countAccountFollowUps).not.toHaveBeenCalled();

    fireEvent.click(within(row).getByRole("button", { name: "지원인력" }));
    fireEvent.click(within(row).getByRole("button", { name: "주거코치" }));
    fireEvent.click(within(row).getAllByRole("button", { name: "지원인력" })[1]);
    fireEvent.click(within(row).getByRole("button", { name: "저장" }));
    fireEvent.click(await screen.findByRole("button", { name: "역할 바꾸기" }));
    await waitFor(() => expect(mocks.updateAccount).toHaveBeenLastCalledWith("w1", { roles: ["coach"] }));
  });

  // 서버가 본인·마지막 관리자 사용 중지를 막는다(B5-015) — 영문 코드 대신 이유를 알린다. 모르는 실패는 예전 문구.
  it.each([
    ["cannot-deactivate-self", "본인 계정은 사용 중지할 수 없습니다."],
    ["cannot-remove-last-admin", "남은 관리자가 없게 되어 바꿀 수 없습니다. 다른 관리자 계정을 먼저 켜 주세요."],
    ["Internal server error", "변경 중 오류가 발생했습니다."],
  ])("사용 중지가 %s로 막히면 우리말로 알린다", async (code, message) => {
    mocks.toggleUserActive.mockRejectedValueOnce(new Error(code));
    render(<AccountList />);
    fireEvent.click(within(activeSection()).getAllByRole("switch")[0]);
    fireEvent.click(await screen.findByRole("button", { name: "사용 중지" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(message));
  });
});

describe("AccountList 계정 추가", () => {
  const open = () => fireEvent.click(screen.getByRole("button", { name: "+ 계정 추가" }));
  const fill = (name: string, loginId: string, password: string) => {
    fireEvent.change(screen.getByPlaceholderText("이름"), { target: { value: name } });
    fireEvent.change(screen.getByPlaceholderText("아이디"), { target: { value: loginId } });
    fireEvent.change(screen.getByPlaceholderText("비밀번호 (6자 이상)"), { target: { value: password } });
  };
  const roleChip = (name: string) => within(screen.getByText("새 계정 추가").parentElement as HTMLElement).getByRole("button", { name });

  it("'+ 계정 추가'는 폼을 열고 '취소'로 바뀌며, 다시 누르면 닫힌다", () => {
    render(<AccountList />);
    expect(screen.queryByText("새 계정 추가")).toBeNull();
    open();
    expect(screen.getByText("새 계정 추가")).toBeTruthy();
    expect((screen.getByPlaceholderText("비밀번호 (6자 이상)") as HTMLInputElement).type).toBe("password");
    expect(screen.getByText(/임시 비밀번호/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByText("새 계정 추가")).toBeNull();
  });

  it("역할은 지원인력이 기본으로 켜져 있고 여러 개를 고를 수 있다 — 고른 순서대로 보낸다", async () => {
    render(<AccountList />);
    open();
    expect(roleChip("지원인력").className).toContain("bg-primary");
    expect(roleChip("주거코치").className).not.toContain("bg-primary");
    fireEvent.click(roleChip("주거코치"));
    fill("새사람", "new1", "pass1234");
    fireEvent.click(screen.getByRole("button", { name: "계정 생성" }));
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("계정이 생성됐습니다."));
    expect(mocks.createAccount).toHaveBeenCalledWith("new1", "pass1234", "새사람", ["worker", "coach"]);
    // 만들면 폼을 닫고, 다시 열면 비어 있다.
    expect(screen.queryByText("새 계정 추가")).toBeNull();
    open();
    expect((screen.getByPlaceholderText("이름") as HTMLInputElement).value).toBe("");
    expect(roleChip("주거코치").className).not.toContain("bg-primary");
  });

  it("빈 칸이 있거나 역할이 없으면 보내지 않고 알린다", () => {
    render(<AccountList />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "계정 생성" }));
    fill("새사람", "new1", "pass1234");
    fireEvent.click(roleChip("지원인력"));
    fireEvent.click(screen.getByRole("button", { name: "계정 생성" }));
    expect(mocks.toast.error.mock.calls).toEqual([
      ["이름, 아이디, 비밀번호를 모두 입력해주세요."],
      ["역할을 1개 이상 선택해주세요."],
    ]);
    expect(mocks.createAccount).not.toHaveBeenCalled();
  });

  it("만드는 동안 '생성 중...'으로 잠기고, 거부되면 우리말 문구를 띄우고 폼을 그대로 둔다", async () => {
    let fail!: (error: Error) => void;
    mocks.createAccount.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    render(<AccountList />);
    open();
    fill("새사람", "new1", "pass1234");
    fireEvent.click(screen.getByRole("button", { name: "계정 생성" }));
    expect((screen.getByRole("button", { name: "생성 중..." }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => fail(new Error("login-id-taken")));
    expect(mocks.toast.error).toHaveBeenCalledWith("이미 사용 중인 아이디입니다.");
    expect((screen.getByPlaceholderText("이름") as HTMLInputElement).value).toBe("새사람");
    expect(screen.getByRole("button", { name: "계정 생성" })).toBeTruthy();
  });
});

describe("AccountList 가입 승인 대기", () => {
  it("이름·아이디·신청 시각(날짜와 시각)과 승인할 역할(기본은 신청 역할)을 보인다", () => {
    render(<AccountList />);
    const section = pendingSection();
    expect(screen.getByText("가입 승인 대기 (1)")).toBeTruthy();
    expect(within(section).getByText("신청서에는 이름과 아이디만 있습니다. 본인이 맞는지 확인한 뒤 승인하세요.")).toBeTruthy();
    expect(within(section).getByText("신청자")).toBeTruthy();
    expect(within(section).getByText(`p1id · 신청 ${formatAuditTimestamp(PENDING.createdAt)}`)).toBeTruthy();
    // 날짜만이 아니라 시각까지 — 같은 날 두 번 신청했는지도 알아보게(B5-015).
    expect(formatAuditTimestamp(PENDING.createdAt)).toMatch(/\d{1,2}:\d{2}/);
    expect(within(section).getAllByRole("button", { pressed: true }).map((b) => b.textContent)).toEqual(["지원인력"]);
    expect(within(section).queryByRole("note")).toBeNull();
  });

  // 실제 인력 이름으로 신청해 아이디를 먼저 잡는 경우(B5-015) — 같은 이름의 다른 계정을 상태와 함께 보인다(띄어쓰기는 무시).
  it("같은 이름의 계정이 있으면 그 아이디와 상태를 함께 보인다", () => {
    mocks.accounts = [
      ...mocks.accounts,
      account("p2", "박 지원", ["worker"], { isActive: false, approvalStatus: "pending", createdAt: "2026-11-02T01:30:00.000Z" }),
    ];
    render(<AccountList />);
    const notes = within(pendingSection()).getAllByRole("note");
    expect(notes).toHaveLength(1);
    expect(notes[0].textContent).toBe("같은 이름의 계정이 있습니다 — w1id(사용 중). 같은 사람인지 확인하세요.");
  });

  it("역할을 바꿔 승인하면 고른 역할로 보내고, 처리 중에는 단추를 잠근다", async () => {
    let finish!: () => void;
    mocks.resolveSignupRequest.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    render(<AccountList />);
    const section = pendingSection();
    fireEvent.click(within(section).getByRole("button", { name: "사회복지사" }));
    expect(within(section).getByRole("button", { name: "사회복지사" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(section).getByRole("button", { name: "승인" }));
    expect(mocks.resolveSignupRequest).toHaveBeenCalledWith("p1", "approve", ["worker", "staff"]);
    expect((within(section).getByRole("button", { name: "처리 중..." }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(section).getByRole("button", { name: "거절" }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(section).getByRole("button", { name: "지원인력" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish());
    expect(mocks.toast.success).toHaveBeenCalledWith("신청자님의 가입을 승인했습니다.");
    expect(within(section).getByRole("button", { name: "승인" })).toBeTruthy();
  });

  it("역할을 모두 끄고 승인하면 보내지 않는다", () => {
    render(<AccountList />);
    const section = pendingSection();
    fireEvent.click(within(section).getByRole("button", { name: "지원인력" }));
    fireEvent.click(within(section).getByRole("button", { name: "승인" }));
    expect(mocks.toast.error).toHaveBeenCalledWith("역할을 1개 이상 선택해주세요.");
    expect(mocks.resolveSignupRequest).not.toHaveBeenCalled();
  });

  it("거절은 확인을 받은 뒤 역할 없이 보내고, 확인을 취소하면 보내지 않는다", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<AccountList />);
    const reject = () => fireEvent.click(within(pendingSection()).getByRole("button", { name: "거절" }));
    reject();
    expect(mocks.resolveSignupRequest).not.toHaveBeenCalled();
    reject();
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("가입 신청을 거절했습니다."));
    expect(mocks.resolveSignupRequest).toHaveBeenCalledWith("p1", "reject", undefined);
    expect(confirm.mock.calls[0][0]).toBe(
      "신청자(p1id)님의 가입 신청을 거절하시겠습니까?\n계정이 삭제되며, 같은 아이디로 다시 신청할 수 있습니다.",
    );
  });

  it("처리 실패는 받은 문구를 그대로 띄운다", async () => {
    mocks.resolveSignupRequest.mockRejectedValueOnce(new Error("이미 처리된 신청입니다."));
    render(<AccountList />);
    fireEvent.click(within(pendingSection()).getByRole("button", { name: "승인" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("이미 처리된 신청입니다."));
  });
});

describe("AccountList 계정 수정 창", () => {
  it("행의 수정 단추는 그 계정으로 창을 열고, 소속 제안은 전 계정 소속을 중복 없이 가나다순으로 준다", () => {
    render(<AccountList />);
    expect(screen.queryByTestId("EditAccountModal")).toBeNull();
    fireEvent.click(within(activeSection()).getAllByRole("button", { name: "계정 수정" })[1]);
    const props = mocks.props.at(-1)!;
    expect(props.account).toBe(STAFF);
    expect(props.orgSuggestions).toEqual(["1팀", "2팀", "본부"]);
    act(() => (props.onClose as () => void)());
    expect(screen.queryByTestId("EditAccountModal")).toBeNull();
  });

  it("창의 비밀번호 초기화는 창을 닫고 그 계정의 재설정 확인을 연다", () => {
    render(<AccountList />);
    fireEvent.click(within(activeSection()).getAllByRole("button", { name: "계정 수정" })[2]);
    act(() => (mocks.props.at(-1)!.onResetPassword as () => void)());
    expect(screen.queryByTestId("EditAccountModal")).toBeNull();
    expect(screen.getByText("비밀번호 재설정").parentElement!.textContent).toContain("박지원님의 비밀번호를 재설정하시겠습니까?");
  });
});

describe("AccountList 비밀번호 재설정 창", () => {
  const openFor = (index: number) =>
    fireEvent.click(within(activeSection()).getAllByRole("button", { name: "비밀번호 초기화" })[index]);

  it("확인을 누르면 그 계정을 재설정하고, 임시 비밀번호를 보여 주며 복사·닫기를 둔다", async () => {
    mocks.resetAccountPassword.mockResolvedValueOnce("Temp-1234");
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<AccountList />);
    openFor(2);
    expect(screen.getByText("비밀번호 재설정")).toBeTruthy();
    expect(resetDialog().getByText("박지원").parentElement!.textContent).toBe("박지원님의 비밀번호를 재설정하시겠습니까?");
    fireEvent.click(screen.getByRole("button", { name: "확인" }));
    await screen.findByText("비밀번호 재설정 완료");
    expect(mocks.resetAccountPassword).toHaveBeenCalledWith("w1");
    expect(mocks.toast.success).toHaveBeenCalledWith("비밀번호가 재설정되었습니다.");
    expect(screen.getByText("Temp-1234").tagName).toBe("CODE");
    expect(screen.getByText(/이 비밀번호를 사용자에게 전달하신 후 창을 닫으세요/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "복사" }));
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("비밀번호가 복사되었습니다."));
    expect(writeText).toHaveBeenCalledWith("Temp-1234");
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.queryByText("비밀번호 재설정 완료")).toBeNull();
  });

  it("처리 중에는 확인·취소가 잠기고 '처리 중...'으로 바뀐다", async () => {
    let finish!: (value: string) => void;
    mocks.resetAccountPassword.mockImplementationOnce(() => new Promise<string>((resolve) => { finish = resolve; }));
    render(<AccountList />);
    openFor(0);
    fireEvent.click(screen.getByRole("button", { name: "확인" }));
    expect((screen.getByRole("button", { name: "처리 중..." }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "취소" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish("X"));
    expect(screen.getByText("비밀번호 재설정 완료")).toBeTruthy();
  });

  it("실패하면 받은 문구를 띄우고 확인 단계로 돌아가며, 취소로 닫는다", async () => {
    mocks.resetAccountPassword.mockRejectedValueOnce(new Error("권한이 없습니다."));
    render(<AccountList />);
    openFor(1);
    fireEvent.click(screen.getByRole("button", { name: "확인" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("권한이 없습니다."));
    expect((screen.getByRole("button", { name: "확인" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByText("비밀번호 재설정")).toBeNull();
  });

  it("창 바탕은 화면 전체를 덮는 어두운 층이다", () => {
    render(<AccountList />);
    openFor(0);
    const overlay = screen.getByText("비밀번호 재설정").parentElement!.parentElement as HTMLElement;
    expect(overlay.className).toBe("fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4");
  });
});

describe("AccountList CSV 미리보기", () => {
  it("CSV 블록을 펼치면 비밀번호 칸은 직접 적어야 한다고 안내한다 (B5-019)", () => {
    render(<AccountList />);
    fireEvent.click(screen.getByRole("button", { name: "CSV 일괄 등록" }));
    expect(screen.getByText(/비밀번호 칸은 6자 이상으로 직접 적어 주세요/)).toBeTruthy();
  });

  it("미리보기 표는 이름·아이디·역할(우리말, 겸직은 함께)을 보인다", async () => {
    render(<AccountList />);
    fireEvent.click(screen.getByRole("button", { name: "CSV 일괄 등록" }));
    const text = "이름,아이디,비밀번호,역할\n홍길동,hong1,pass1234,주거코치+지원인력";
    const file = new File([text], "upload.csv", { type: "text/csv" });
    Object.defineProperty(file, "text", { value: async () => text });
    await act(async () => {
      fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
    });
    const table = screen.getByText("hong1").closest("table") as HTMLTableElement;
    expect(Array.from(table.querySelectorAll("th")).map((th) => th.textContent)).toEqual(["이름", "아이디", "역할"]);
    expect(Array.from(table.querySelectorAll("tbody td")).map((td) => td.textContent)).toEqual(["홍길동", "hong1", "주거코치·지원인력"]);
  });
});
