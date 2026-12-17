// src/features/settings/components/client/ClientInlineEditor.test.tsx
// @vitest-environment jsdom
// 대상자 편집 폼이 저장 요청으로 무엇을 보내는지 — 화면의 값 초기화(문서 → 입력 문자열)와 "빈 칸 = 삭제"(deleteFields).
// 폼 상태를 훅(useClientEditorForm) 하나로 옮기기 전 동작을 고정한다(A6-075). 저장 규칙 자체는 clientEditorForm.test가 본다.
// 저장된 복지부 배정을 바꾸면 이월이 다시 계산된다고 그 자리에서 알린다(설계 D6-02).
// 자정 분할을 바꿔 저장하면 이미 저장된 근무를 다시 계산하는 알림(관리자)이나 관리자에게 부탁하라는 안내(사회복지사)를 띄운다(설계 E32).
// 묶음은 요약 줄로 서고 '수정'을 누른 줄만 칸이 펼쳐진다(사용자 결정 2026-12-17) — 칸을 만지는 테스트는 먼저 그 줄을 연다(`openRow`).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Client } from "@/types";

const mocks = vi.hoisted(() => ({
  saveClient: vi.fn(async (_data: Record<string, unknown>, _id?: string, _opts?: { deleteFields?: string[] }) => {}),
  deleteClient: vi.fn(async () => {}),
  hardDeleteClient: vi.fn(async () => {}),
  toastError: vi.fn(),
  toastPlain: vi.fn(),
  previewScheduleRecalc: vi.fn(),
  applyScheduleRecalc: vi.fn(),
}));

// 비활성화 확인 창의 정리 서비스는 근무·할 일 서비스(Firebase)를 끌어와 대신한다 — 건수는 끝나지 않는 약속(세는 중).
vi.mock("@/services/client-cleanup.service", () => ({
  countClientFollowUps: vi.fn(() => new Promise(() => {})),
  cleanUpClientFollowUps: vi.fn(),
  ClientCleanupError: Error,
}));
vi.mock("@/services/client.service", () => ({
  saveClient: mocks.saveClient,
  deleteClient: mocks.deleteClient,
  hardDeleteClient: mocks.hardDeleteClient,
}));
vi.mock("react-hot-toast", () => ({ default: Object.assign(mocks.toastPlain, { success: vi.fn(), error: mocks.toastError }) }));
vi.mock("@/services/scheduleRecalc.service", () => ({
  previewScheduleRecalc: mocks.previewScheduleRecalc,
  applyScheduleRecalc: mocks.applyScheduleRecalc,
}));

import { ClientInlineEditor } from "@/features/settings/components/client/ClientInlineEditor";

const STAFF = [
  { uid: "w1", name: "김가순", roles: ["worker"] },
  { uid: "w2", name: "박한나", roles: ["worker"] },
] as never;

/** 편집기가 다루는 필드를 거의 다 채운 대상자. */
const FULL: Client = {
  id: "c1",
  name: "홍길동",
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  assigneeIds: ["w1"],
  team: "1팀",
  activitySupportVoucher: { national: 120, metro: 20 },
  activitySupportCarryoverStartMonth: 3,
  activitySupportCarryoverStartYear: 2026,
  activitySupportInitialCarryover: 5,
  activitySupportLunarHolidayExtraHours: 8,
  splitBonusAtMidnight: true,
  serviceLimits: { 활동지원: 140, 주간활동: 100, 방문요양: 30, 돌봄코치: 59, 시니어: 12 },
  dayActivityExtendedHours: 20,
  longTermCareGrade: "3등급",
  longTermCareDaycareBonus: true,
  careCoachAnnualLimit: 240,
  availableWindows: { 1: [{ startTime: "09:00", endTime: "18:00" }] },
  defaultSessionHours: 3,
} as Client;

function renderEditor(client: Client, isAdminUser = true) {
  render(<ClientInlineEditor client={client} isAdminUser={isAdminUser} staffList={STAFF} teams={["1팀", "2팀"]} onClose={vi.fn()} />);
}

/** 요약 줄을 펼친다 — 칸은 펼친 줄 안에만 있다. */
function openRow(...labels: string[]) {
  for (const label of labels) fireEvent.click(screen.getByRole("button", { name: `${label} 수정` }));
}

/** 요약 줄 하나(이름·요약·배지) — 단추 이름으로 찾는다. */
function row(label: string): HTMLElement {
  const button = screen.getByRole("button", { name: new RegExp(`^${label} (수정|완료)$`) });
  return button.closest("[data-section]") as HTMLElement;
}

async function save() {
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(mocks.saveClient).toHaveBeenCalledTimes(1));
  const [updates, id, opts] = mocks.saveClient.mock.calls[0];
  return { updates, id, deleteFields: opts?.deleteFields ?? [] };
}

beforeEach(() => vi.clearAllMocks());

describe("ClientInlineEditor 저장 요청", () => {
  it("아무것도 고치지 않고 저장하면 문서 값을 그대로 다시 보낸다(관리자)", async () => {
    renderEditor(FULL);
    const { updates, id, deleteFields } = await save();
    expect(id).toBe("c1");
    expect(updates).toEqual({
      serviceLimits: { 활동지원: 140, 주간활동: 100, 방문요양: 30, 돌봄코치: 59, 시니어: 12 },
      assigneeIds: ["w1"],
      team: "1팀",
      activitySupportVoucher: { national: 120, metro: 20 },
      activitySupportCarryoverStartMonth: 3,
      activitySupportCarryoverStartYear: 2026,
      activitySupportInitialCarryover: 5,
      activitySupportLunarHolidayExtraHours: 8,
      splitBonusAtMidnight: true,
      dayActivityExtendedHours: 20,
      longTermCareGrade: "3등급",
      longTermCareDaycareBonus: true,
      careCoachAnnualLimit: 240,
      availableWindows: { 1: [{ startTime: "09:00", endTime: "18:00" }] },
      defaultSessionHours: 3,
    });
    expect(deleteFields).toEqual([]);
  });

  it("빈 대상자는 시작월 1만 싣고 나머지 키는 지우라고 보낸다", async () => {
    renderEditor({ id: "c2", name: "빈칸", isActive: true, createdAt: "", assigneeIds: [] } as Client);
    const { updates, deleteFields } = await save();
    expect(updates).toEqual({ serviceLimits: {}, assigneeIds: [], activitySupportCarryoverStartMonth: 1 });
    expect(deleteFields).toEqual([
      "team", "activitySupportVoucher", "activitySupportCarryoverStartYear", "activitySupportInitialCarryover", "activitySupportLunarHolidayExtraHours",
      "splitBonusAtMidnight", "dayActivityExtendedHours", "longTermCareGrade", "longTermCareDaycareBonus", "careCoachAnnualLimit",
      "availableWindows", "defaultSessionHours",
    ]);
  });

  it("값을 지우면 그 키를 지우라고 보낸다(빈 칸 = 삭제)", async () => {
    renderEditor(FULL);
    openRow("활동지원", "장기요양", "이용 시간대");
    const numberInputs = () => screen.getAllByPlaceholderText("—") as HTMLInputElement[];
    // 바우처 서울시(두 번째 칸)를 지우고, 데이케어 가산을 풀고, 1회 이용시간도 지운다.
    fireEvent.change(numberInputs()[1], { target: { value: "" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /데이케어 월 15회 이상/ }));
    fireEvent.change(screen.getByLabelText("1회 이용시간"), { target: { value: "" } });
    // 자정 분할을 끄고, 시간대 지정을 끈다(미설정 = 키 삭제).
    fireEvent.click(screen.getByRole("checkbox", { name: /자정 기준 가산 분할/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /시간대 지정/ }));
    const { updates, deleteFields } = await save();
    expect(updates.activitySupportVoucher).toEqual({ national: 120 });
    expect(updates.serviceLimits).toEqual({ 활동지원: 120, 주간활동: 100, 방문요양: 30, 돌봄코치: 59, 시니어: 12 });
    expect(deleteFields).toEqual(["splitBonusAtMidnight", "longTermCareDaycareBonus", "availableWindows", "defaultSessionHours"]);
  });

  it("확장형 체크를 풀면 확장형 키를 지우고, 팀·담당자를 바꾸면 그 값으로 보낸다", async () => {
    renderEditor(FULL);
    openRow("주간활동", "팀");
    fireEvent.click(screen.getByRole("checkbox", { name: "확장형" }));
    fireEvent.change(screen.getByDisplayValue("1팀"), { target: { value: "2팀" } });
    const { updates, deleteFields } = await save();
    expect(deleteFields).toEqual(["dayActivityExtendedHours"]);
    expect(updates.team).toBe("2팀");
  });

  it("사회복지사(관리자 아님)는 팀·담당자를 보내지 않는다", async () => {
    renderEditor(FULL, false);
    const { updates } = await save();
    expect(updates).not.toHaveProperty("team");
    expect(updates).not.toHaveProperty("assigneeIds");
  });

  it("숫자가 아닌 값이 있으면 저장하지 않고, 접어 둔 그 줄을 다시 펼쳐 칸 아래에 안내한다", async () => {
    renderEditor(FULL);
    openRow("이용 시간대");
    fireEvent.change(screen.getByLabelText("1회 이용시간"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "이용 시간대 완료" }));
    expect(screen.queryByLabelText("1회 이용시간")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(mocks.saveClient).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith("입력값을 확인해주세요.");
    expect(screen.getByRole("region", { name: "이용 시간대 수정" })).toBeTruthy();
    expect(screen.getByText("0보다 크고 24 이하인 시간을 입력해주세요.")).toBeTruthy();
    expect(row("이용 시간대").textContent).toContain("확인 필요");
  });
});

// 월 한도액은 대상자에 넣지 않는다 — 등급만 고르고 데이케어 가산을 체크한다(단가표의 등급별 한도액 × 가산, 사용자 결정 2026-12-16).
describe("ClientInlineEditor 장기요양 — 등급과 데이케어 가산", () => {
  const bonusBox = () => screen.getByRole("checkbox", { name: /데이케어 월 15회 이상/ }) as HTMLInputElement;

  it("월 한도 입력칸이 없고, 등급이 없거나 인지지원등급이면 가산 칸을 끈다", () => {
    renderEditor({ id: "c3", name: "등급없음", isActive: true, createdAt: "", assigneeIds: [] } as Client);
    fireEvent.click(screen.getByRole("button", { name: "장기요양 추가" }));
    expect(screen.queryByText("월 한도")).toBeNull();
    expect(bonusBox().disabled).toBe(true);
    fireEvent.change(screen.getByDisplayValue("선택 안 함"), { target: { value: "인지지원등급" } });
    expect(bonusBox().disabled).toBe(true);
    expect(screen.getByText(/인지지원등급은 데이케어 가산이 없습니다/)).toBeTruthy();
    fireEvent.change(screen.getByDisplayValue("인지지원등급"), { target: { value: "2등급" } });
    expect(bonusBox().disabled).toBe(false);
  });

  it("체크하면 데이케어 가산을 true로 보내고, 체크한 채 인지지원등급으로 바꾸면 지우라고 보낸다", async () => {
    renderEditor({ id: "c4", name: "요양", isActive: true, createdAt: "", assigneeIds: [], longTermCareGrade: "4등급" } as Client);
    openRow("장기요양");
    fireEvent.click(bonusBox());
    fireEvent.change(screen.getByDisplayValue("4등급"), { target: { value: "인지지원등급" } });
    const { updates, deleteFields } = await save();
    expect(updates.longTermCareGrade).toBe("인지지원등급");
    expect(updates).not.toHaveProperty("longTermCareDaycareBonus");
    expect(deleteFields).toContain("longTermCareDaycareBonus");
  });

  it("가산 있는 등급에서 체크하면 true로 보낸다", async () => {
    renderEditor({ id: "c5", name: "요양", isActive: true, createdAt: "", assigneeIds: [], longTermCareGrade: "1등급" } as Client);
    openRow("장기요양");
    fireEvent.click(bonusBox());
    const { updates, deleteFields } = await save();
    expect(updates.longTermCareDaycareBonus).toBe(true);
    expect(deleteFields).not.toContain("longTermCareDaycareBonus");
  });
});

// 자정 분할 도움말 말풍선은 예전에 체크박스 <label> 안에 있어, 열린 말풍선을 누르면 라벨이 눌린 것으로 처리돼
// 체크가 뒤집혔다 — 모르는 사이 저장하면 가산 분할 설정이 바뀐다. 도움말을 라벨 밖으로 뺐다(3-1 리뷰).
describe("ClientInlineEditor 자정 분할 도움말", () => {
  it("도움말 단추·말풍선을 눌러도 자정 분할 체크는 그대로다", async () => {
    renderEditor(FULL);
    openRow("활동지원");
    const checkbox = screen.getByRole("checkbox", { name: /자정 기준 가산 분할/ }) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "자정 분할 도움말" }));
    fireEvent.click(screen.getByRole("tooltip"));
    expect(checkbox.checked).toBe(true);
    const { updates, deleteFields } = await save();
    expect(updates.splitBonusAtMidnight).toBe(true);
    expect(deleteFields).not.toContain("splitBonusAtMidnight");
  });
});

// 담당자 선택기는 안내 문구 위에 있다 — 예전 문구는 '아래에서'라고 했다(A6-079).
describe("ClientInlineEditor 담당자 안내", () => {
  it("담당 인력이 없으면 위의 선택기에서 지정하라고 안내한다", () => {
    renderEditor({ ...FULL, assigneeIds: [] });
    expect(screen.getByText("담당 인력이 없으면 이 대상자의 근무를 등록할 수 없습니다. 위에서 지정 후 저장해주세요.")).toBeTruthy();
  });
});

describe("ClientInlineEditor 비활성화", () => {
  it("비활성화는 맨 아래 글 단추로 열고, 바로 지우지 않고 확인 창을 연다(설계 D4-01)", () => {
    renderEditor(FULL);
    expect(screen.queryByRole("button", { name: "비활성화 (이력 보존)" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "이 대상자를 비활성화하거나 삭제하려면" }));
    fireEvent.click(screen.getByRole("button", { name: "비활성화 (이력 보존)" }));
    expect(screen.getByRole("dialog", { name: '"홍길동" 비활성화' })).toBeTruthy();
    expect(screen.getByText("건수를 세는 중…")).toBeTruthy();
    expect(mocks.deleteClient).not.toHaveBeenCalled();
  });
});

describe("ClientInlineEditor 복지부 배정 변경 알림 (설계 D6-02)", () => {
  const notice = () => screen.queryByText(/올해 지난달까지의 이월도 새 배정으로 다시 계산됩니다/);

  it("저장된 복지부 배정을 바꾸면 알리고, 원래 값으로 돌리면 거둔다", () => {
    renderEditor(FULL);
    openRow("활동지원");
    expect(notice()).toBeNull();
    fireEvent.change(screen.getByLabelText("복지부 바우처"), { target: { value: "100" } });
    expect(notice()).not.toBeNull();
    fireEvent.change(screen.getByLabelText("복지부 바우처"), { target: { value: "120" } });
    expect(notice()).toBeNull();
  });

  it("처음 넣는 복지부 배정은 쌓인 이월이 없어 알리지 않는다", () => {
    renderEditor({ ...FULL, activitySupportVoucher: { metro: 20 } } as Client);
    openRow("활동지원");
    fireEvent.change(screen.getByLabelText("복지부 바우처"), { target: { value: "100" } });
    expect(notice()).toBeNull();
  });

  it("'이월 시작 연·월을 이번 달로'를 누르면 이번 연·월을 넣는다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 9));
    try {
      renderEditor(FULL);
      openRow("활동지원");
      fireEvent.change(screen.getByLabelText("복지부 바우처"), { target: { value: "100" } });
      fireEvent.click(screen.getByRole("button", { name: "이월 시작 연·월을 이번 달로" }));
      expect(screen.getByLabelText("이월 시작 연도")).toHaveProperty("value", "2026");
      expect(screen.getByLabelText("이월 시작월")).toHaveProperty("value", "12");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ClientInlineEditor 자정 분할 변경 뒤 다시 계산 (설계 E32)", () => {
  const SPLIT_LABEL = "자정 기준 가산 분할을 바꿨습니다 — 이미 저장된 근무";
  const toggleSplitAndSave = async () => {
    openRow("활동지원");
    fireEvent.click(screen.getByRole("checkbox", { name: "자정 기준 가산 분할" }));
    await save();
  };

  it("관리자가 바꿔 저장하면 이 대상자의 활동지원·자부담 근무를 이번 달 1일부터 세고 다시 계산한다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 14));
    mocks.previewScheduleRecalc.mockResolvedValue({ applied: false, changeCount: 3, byService: { 활동지원: 3 }, months: ["2026-12"] });
    try {
      renderEditor(FULL);
      expect(screen.queryByRole("region", { name: SPLIT_LABEL })).toBeNull();
      await toggleSplitAndSave();
      const region = await screen.findByRole("region", { name: SPLIT_LABEL });
      expect(region.textContent).toContain("2026-12-01 ~ 2027-03-02");
      fireEvent.click(screen.getByRole("button", { name: "영향 받는 근무 세기" }));
      await screen.findByText(/근무 3건의 가산/);
      expect(mocks.previewScheduleRecalc).toHaveBeenCalledWith({
        from: "2026-12-01", to: "2027-03-02", services: ["활동지원", "자부담"], clientId: "c1",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("다른 것만 고쳐 저장하면 알리지 않고, 사회복지사는 관리자에게 부탁하라는 안내만 받는다", async () => {
    renderEditor(FULL);
    await save();
    expect(screen.queryByRole("region", { name: SPLIT_LABEL })).toBeNull();
    expect(mocks.toastPlain).not.toHaveBeenCalled();
  });

  it("사회복지사가 바꿔 저장하면 다시 계산 칸 대신 안내만", async () => {
    renderEditor(FULL, false);
    await toggleSplitAndSave();
    await waitFor(() => expect(mocks.toastPlain).toHaveBeenCalledWith(expect.stringContaining("관리자에게"), expect.anything()));
    expect(screen.queryByRole("region", { name: SPLIT_LABEL })).toBeNull();
  });
});

// 쓰는 서비스만 줄로 선다(사용자 요청 2026-12-16) — 값이 빈 묶음은 '서비스 추가'로 연다. 숨겨도 저장 요청은 그대로다.
describe("ClientInlineEditor 요약 줄과 서비스 추가", () => {
  const EMPTY = { id: "c6", name: "새대상자", isActive: true, createdAt: "", assigneeIds: ["w1"] } as Client;
  const addRow = () => screen.getByRole("group", { name: "서비스 추가" });

  it("묶음마다 한 줄 요약만 보이고 칸은 접혀 있다", () => {
    renderEditor(FULL);
    expect(row("팀").textContent).toContain("1팀");
    expect(row("담당자").textContent).toContain("김가순 · 1명");
    expect(row("활동지원").textContent).toContain("월 140h (복지부 120 + 서울시 20) · 이월 2026년 3월부터 5h · 명절 추가 8h · 자정 분할");
    expect(row("장기요양").textContent).toContain("3등급 · 데이케어 가산 · 방문요양 30h");
    expect(row("주간활동").textContent).toContain("100h · 확장형 20h");
    expect(row("시니어").textContent).toContain("12회");
    expect(row("돌봄코치").textContent).toContain("59h · 연간 240h");
    expect(row("이용 시간대").textContent).toContain("월 09:00–18:00 · 1회 3h");
    expect(screen.queryByLabelText("복지부 바우처")).toBeNull();
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("값이 든 서비스만 줄이 있고 나머지는 추가 단추로 둔다", () => {
    renderEditor(FULL);
    expect(screen.queryByRole("button", { name: "일용근로 수정" })).toBeNull();
    expect(within(addRow()).getAllByRole("button", { name: /추가$/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["일용근로 추가", "자부담 추가"]);
  });

  it("빈 대상자는 서비스 줄 없이 추가 단추만 보이고, 누르면 그 줄을 펼쳐 첫 칸에 포커스한다", async () => {
    renderEditor(EMPTY);
    expect(screen.queryByRole("button", { name: "활동지원 수정" })).toBeNull();
    fireEvent.click(within(addRow()).getByRole("button", { name: "활동지원 추가" }));
    expect(screen.getByRole("region", { name: "활동지원 수정" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("복지부 바우처")));
    expect(within(addRow()).queryByRole("button", { name: "활동지원 추가" })).toBeNull();
  });

  it("추가하고 비운 채 접으면 다시 추가 단추로 돌아간다", () => {
    renderEditor(EMPTY);
    fireEvent.click(within(addRow()).getByRole("button", { name: "시니어 추가" }));
    fireEvent.click(screen.getByRole("button", { name: "시니어 완료" }));
    expect(screen.queryByRole("button", { name: "시니어 수정" })).toBeNull();
    expect(within(addRow()).getByRole("button", { name: "시니어 추가" })).toBeTruthy();
  });

  it("쓰던 서비스의 값을 지우면 줄은 남아 '한도 없음'·'고침'을 보이고, 저장 요청에서 빠진다", async () => {
    renderEditor(FULL);
    openRow("시니어");
    fireEvent.change(screen.getByLabelText("시니어"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "시니어 완료" }));
    expect(row("시니어").textContent).toContain("한도 없음");
    expect(row("시니어").textContent).toContain("고침");
    const { updates } = await save();
    expect(updates.serviceLimits).toEqual({ 활동지원: 140, 주간활동: 100, 방문요양: 30, 돌봄코치: 59 });
  });

  it("담당자가 없는 대상자(관리자)는 담당자 줄을 처음부터 펼친다", () => {
    renderEditor({ ...EMPTY, assigneeIds: [] });
    expect(screen.getByRole("region", { name: "담당자 수정" })).toBeTruthy();
    expect(row("담당자").textContent).toContain("지정 안 됨");
  });

  it("사회복지사에게 담당자 줄은 읽기 전용이다", () => {
    renderEditor(FULL, false);
    expect(screen.getByText("김가순")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "담당자 수정" })).toBeNull();
    expect(screen.getByText("담당자 변경은 관리자에게 요청해주세요.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "팀 수정" })).toBeNull();
  });
});

describe("ClientInlineEditor 저장 줄", () => {
  it("고친 줄을 접어도 '고친 곳'으로 알리고, 저장하면 거둔다", async () => {
    renderEditor(FULL);
    const notice = () => screen.queryByText(/^고친 곳:/);
    expect(notice()).toBeNull();
    openRow("시니어");
    fireEvent.change(screen.getByLabelText("시니어"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "시니어 완료" }));
    expect(notice()?.textContent).toBe("고친 곳: 시니어 — 저장하세요");
    await save();
    await waitFor(() => expect(notice()).toBeNull());
  });
});
