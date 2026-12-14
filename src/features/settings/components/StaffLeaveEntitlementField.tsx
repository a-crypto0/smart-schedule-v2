// src/features/settings/components/StaffLeaveEntitlementField.tsx
// 직원 연차 부여일수 — 직원마다 값 하나(`settings/staffLeaveEntitlements`)이고 해마다 따로 저장하지 않는다.
// 그래서 바꾸면 지난 해를 볼 때도 새 값으로 잔여를 센다 — 고치는 동안 그 사실을 알린다(설계 D6-02).
"use client";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/Button";
import { DEFAULT_ANNUAL_LEAVE_DAYS } from "@/domain/payroll/staffAttendance";
import {
  saveStaffLeaveEntitlement,
  subscribeStaffLeaveEntitlements,
} from "@/services/staff-attendance.service";

export const LEAVE_ENTITLEMENT_CHANGE_NOTICE =
  "부여일수는 해마다 따로 저장되지 않습니다 — 저장하면 지난 해를 포함해 모든 해의 잔여 연차를 이 값으로 셉니다.";

/** 선택한 직원의 부여일수 — 저장값을 따르되 고치는 동안(dirty)에는 덮어쓰지 않는다. */
export function useStaffLeaveEntitlement(staffId: string) {
  const [entitlements, setEntitlements] = useState<Record<string, number>>({});
  const [value, setValue] = useState(DEFAULT_ANNUAL_LEAVE_DAYS);
  const [dirty, setDirty] = useState(false);

  useEffect(() => subscribeStaffLeaveEntitlements(setEntitlements), []);
  useEffect(() => {
    if (dirty || !staffId) return;
    setValue(entitlements[staffId] ?? DEFAULT_ANNUAL_LEAVE_DAYS);
  }, [staffId, entitlements, dirty]);

  return {
    value,
    dirty,
    edit: (next: number) => { setValue(next); setDirty(true); },
    /** 고친 값을 버린다 — 직원을 바꿀 때·저장한 뒤. */
    settle: () => setDirty(false),
  };
}

export function StaffLeaveEntitlementField({ staffId, entitlement }: {
  staffId: string;
  entitlement: ReturnType<typeof useStaffLeaveEntitlement>;
}) {
  const [saving, setSaving] = useState(false);
  const { value, dirty, edit, settle } = entitlement;

  async function save() {
    setSaving(true);
    try {
      await saveStaffLeaveEntitlement(staffId, value);
      settle();
      toast.success("연차 부여일수를 저장했습니다.");
    } catch {
      toast.error("연차 부여일수 저장에 실패했습니다.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-1">
      <span className="settings-label">연차 부여 (일)</span>
      <div className="flex gap-1.5">
        <input
          type="number"
          min={0}
          step={0.5}
          value={value}
          onChange={(event) => edit(Number(event.target.value))}
          className="settings-input"
          aria-label="연차 부여 일수"
        />
        <Button
          type="button"
          size="sm"
          variant={dirty ? "primary" : "outline"}
          disabled={!dirty || saving || !staffId}
          onClick={save}
        >
          {saving ? "저장 중..." : "저장"}
        </Button>
      </div>
      {dirty ? (
        <p role="note" className="text-xs text-foreground">⚠️ {LEAVE_ENTITLEMENT_CHANGE_NOTICE}</p>
      ) : (
        <p className="text-xs text-muted-foreground">직원별로 저장되어 새로고침해도 유지됩니다.</p>
      )}
    </div>
  );
}
