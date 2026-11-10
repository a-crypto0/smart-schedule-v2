// @vitest-environment jsdom
// src/features/calendar/modals/TodoModal.test.tsx
// 할 일 공개 범위(B5-013) — 기본은 사회복지사만, '담당 지원인력에게도 보이기'를 체크한 것만 지원인력에게 간다.
// 할 일 내용에는 상담·내부 메모가 적히므로 기본이 열려 있으면 지원인력에게 그대로 샜다.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Todo, TodoModalState } from "@/types";

const mocks = vi.hoisted(() => ({
  saveTodo: vi.fn(async (_data: Record<string, unknown>, _id?: string) => {}),
  user: null as AppUser | null,
}));

vi.mock("react-hot-toast", () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@/services/todo.service", () => ({ saveTodo: mocks.saveTodo, deleteTodo: vi.fn() }));

import { TodoModal } from "./TodoModal";

const ADMIN = {
  uid: "admin-1", loginId: "admin", name: "관리자", role: "admin", roles: ["admin"],
  email: "admin@center.local", isActive: true, createdAt: "",
} as AppUser;
const STAFF = { ...ADMIN, uid: "staff-1", role: "staff", roles: ["staff"] } as AppUser;

const client: Client = { id: "c1", name: "김대상", assignedStaffIds: ["staff-1", "w1"], isActive: true, createdAt: "" };
const LABEL = "담당 지원인력에게도 보이기";

function open(data: Todo | null = null, presetClientId = "c1"): TodoModalState {
  return { isOpen: true, mode: data ? "edit" : "create", date: "2026-11-10", data, presetClientId };
}

async function save() {
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(mocks.saveTodo).toHaveBeenCalledTimes(1));
  return mocks.saveTodo.mock.calls[0];
}

describe("TodoModal — 공개 범위", () => {
  beforeEach(() => {
    mocks.saveTodo.mockClear();
    mocks.user = STAFF;
  });
  afterEach(cleanup);

  it("새 할 일은 체크가 꺼진 채 열리고, 그대로 저장하면 사회복지사만 공개다", async () => {
    render(<TodoModal state={open()} clients={[client]} onClose={() => {}} />);
    const box = screen.getByRole("checkbox", { name: new RegExp(LABEL) }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "보호자 상담" } });
    const [data, id] = await save();
    expect(data).toMatchObject({ clientId: "c1", content: "보호자 상담", visibleToWorkers: false });
    expect(id).toBeUndefined();
  });

  it("체크하면 담당 지원인력에게도 공개로 저장한다", async () => {
    render(<TodoModal state={open()} clients={[client]} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(LABEL) }));
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "약 챙기기" } });
    const [data] = await save();
    expect(data).toMatchObject({ visibleToWorkers: true });
  });

  it("수정은 저장된 값으로 열린다 — 필드가 없던 할 일은 꺼짐", () => {
    const base: Todo = {
      id: "t1", date: "2026-11-10", clientId: "c1", clientName: "김대상", content: "메모", isDone: false,
      createdBy: "staff-1", updatedBy: "staff-1", createdAt: "", updatedAt: "",
    };
    const { rerender } = render(<TodoModal state={open({ ...base, visibleToWorkers: true })} clients={[client]} onClose={() => {}} />);
    expect((screen.getByRole("checkbox", { name: new RegExp(LABEL) }) as HTMLInputElement).checked).toBe(true);
    rerender(<TodoModal state={open(base)} clients={[client]} onClose={() => {}} />);
    expect((screen.getByRole("checkbox", { name: new RegExp(LABEL) }) as HTMLInputElement).checked).toBe(false);
  });

  it("센터 공통(대상자 없음)에는 체크가 없고 false로 저장한다", async () => {
    mocks.user = ADMIN;
    render(<TodoModal state={open(null, "")} clients={[client]} onClose={() => {}} />);
    expect(screen.queryByRole("checkbox", { name: new RegExp(LABEL) })).toBeNull();
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "센터 회의" } });
    const [data] = await save();
    expect(data).toMatchObject({ clientId: null, visibleToWorkers: false });
  });
});
