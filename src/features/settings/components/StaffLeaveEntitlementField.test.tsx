// src/features/settings/components/StaffLeaveEntitlementField.test.tsx
// @vitest-environment jsdom
// 연차 부여일수 — 고치는 동안 '모든 해의 잔여를 이 값으로 센다'를 알리고, 저장하면 알림이 사라진다(설계 D6-02).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const services = vi.hoisted(() => ({
  saveStaffLeaveEntitlement: vi.fn(async () => {}),
  subscribeStaffLeaveEntitlements: vi.fn((cb: (value: Record<string, number>) => void) => {
    cb({ s1: 12 });
    return () => {};
  }),
}));
vi.mock("@/services/staff-attendance.service", () => services);
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const { StaffLeaveEntitlementField, useStaffLeaveEntitlement, LEAVE_ENTITLEMENT_CHANGE_NOTICE } =
  await import("./StaffLeaveEntitlementField");

function Harness({ staffId }: { staffId: string }) {
  const entitlement = useStaffLeaveEntitlement(staffId);
  return <StaffLeaveEntitlementField staffId={staffId} entitlement={entitlement} />;
}

afterEach(() => vi.clearAllMocks());

describe("StaffLeaveEntitlementField (설계 D6-02)", () => {
  it("저장값을 보이고, 고치기 전에는 알리지 않는다", () => {
    render(<Harness staffId="s1" />);
    expect(screen.getByLabelText("연차 부여 일수")).toHaveProperty("value", "12");
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("고치는 동안 모든 해의 잔여가 바뀐다고 알리고, 저장하면 알림을 거둔다", async () => {
    render(<Harness staffId="s1" />);
    fireEvent.change(screen.getByLabelText("연차 부여 일수"), { target: { value: "15" } });
    expect(screen.getByRole("note").textContent).toContain(LEAVE_ENTITLEMENT_CHANGE_NOTICE);
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(services.saveStaffLeaveEntitlement).toHaveBeenCalledWith("s1", 15));
    await waitFor(() => expect(screen.queryByRole("note")).toBeNull());
  });
});
