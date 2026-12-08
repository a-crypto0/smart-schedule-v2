// src/features/settings/components/StaffAttendancePanel.tsx
"use client";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { STAFF_ATTENDANCE_TYPE_LABELS } from "@/constants";
import { subscribeAdminAndStaffUsers } from "@/services/user.service";
import { hasAnyRole } from "@/domain/access/roles";
import {
  deleteStaffAttendance,
  saveStaffAttendance,
  saveStaffLeaveEntitlement,
  subscribeStaffAttendanceForStaff,
  subscribeStaffLeaveEntitlements,
} from "@/services/staff-attendance.service";
import {
  DEFAULT_ANNUAL_LEAVE_DAYS,
  STAFF_ATTENDANCE_TYPES,
  calcStaffAttendanceStats,
} from "@/domain/payroll/staffAttendance";
import type { AppUser, StaffAttendance, StaffAttendanceType } from "@/types";
import toast from "react-hot-toast";

const today = () => new Date().toISOString().slice(0, 10);

interface AttendanceForm {
  date: string;
  type: StaffAttendanceType;
  note: string;
}

const EMPTY_FORM: AttendanceForm = {
  date: today(),
  type: "annual",
  note: "",
};

export function StaffAttendancePanel() {
  const [users, setUsers] = useState<AppUser[]>([]);
  const [records, setRecords] = useState<StaffAttendance[]>([]);
  const [year, setYear] = useState(new Date().getFullYear());
  const [annualEntitlement, setAnnualEntitlement] = useState(DEFAULT_ANNUAL_LEAVE_DAYS);
  const [selectedStaffId, setSelectedStaffId] = useState("");
  const [form, setForm] = useState<AttendanceForm>(EMPTY_FORM);
  const [editTarget, setEditTarget] = useState<StaffAttendance | null>(null);
  const [saving, setSaving] = useState(false);
  // 퇴사자(비활성) 과거 근태 조회용 토글
  const [includeInactive, setIncludeInactive] = useState(false);
  // 직원별 연차 부여일수 — 서버 저장값 (settings/staffLeaveEntitlements)
  const [entitlements, setEntitlements] = useState<Record<string, number>>({});
  const [entDirty, setEntDirty] = useState(false);
  const [entSaving, setEntSaving] = useState(false);

  // 근태는 관리자·사회복지사만 대상이라 그 역할만 구독한다(전체 users 130건 → 수십 건).
  useEffect(() => subscribeAdminAndStaffUsers(setUsers), []);
  useEffect(() => subscribeStaffLeaveEntitlements(setEntitlements), []);

  useEffect(
    () => subscribeStaffAttendanceForStaff(selectedStaffId, year, setRecords),
    [selectedStaffId, year],
  );

  // 저장된 부여값으로 동기화 — 편집 중(dirty)에는 덮어쓰지 않음
  useEffect(() => {
    if (entDirty || !selectedStaffId) return;
    setAnnualEntitlement(entitlements[selectedStaffId] ?? DEFAULT_ANNUAL_LEAVE_DAYS);
  }, [selectedStaffId, entitlements, entDirty]);

  const staffUsers = useMemo(
    () => users
      .filter((user) => (includeInactive || user.isActive) && hasAnyRole(user, ["admin", "staff"]))
      .sort((a, b) => a.name.localeCompare(b.name, "ko")),
    [users, includeInactive],
  );

  useEffect(() => {
    if (staffUsers.length === 0) {
      setSelectedStaffId("");
      return;
    }
    if (!selectedStaffId || !staffUsers.some((user) => user.uid === selectedStaffId)) {
      setSelectedStaffId(staffUsers[0].uid);
    }
  }, [selectedStaffId, staffUsers]);

  const selectedStaff = staffUsers.find((user) => user.uid === selectedStaffId);
  const selectedRecords = records
    .filter((record) => record.staffId === selectedStaffId && record.date.slice(0, 4) === String(year))
    .sort((a, b) => b.date.localeCompare(a.date));
  const stats = calcStaffAttendanceStats(selectedRecords, year, annualEntitlement);

  function resetForm() {
    setEditTarget(null);
    setForm({ ...EMPTY_FORM, date: today() });
  }

  function openEdit(record: StaffAttendance) {
    setEditTarget(record);
    setSelectedStaffId(record.staffId);
    setForm({
      date: record.date,
      type: record.type,
      note: record.note,
    });
  }

  async function handleSave() {
    if (!selectedStaff) {
      toast.error("직원을 선택해주세요.");
      return;
    }
    if (!form.date) {
      toast.error("근태 일자를 입력해주세요.");
      return;
    }

    setSaving(true);
    try {
      await saveStaffAttendance({
        staffId: selectedStaff.uid,
        staffName: selectedStaff.name,
        date: form.date,
        type: form.type,
        note: form.note.trim(),
      }, editTarget?.id);
      toast.success(editTarget ? "근태 기록이 수정됐습니다." : "근태 기록이 추가됐습니다.");
      resetForm();
    } catch {
      toast.error("근태 기록 저장 중 오류가 발생했습니다.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(record: StaffAttendance) {
    if (!confirm(`${record.staffName}님의 ${record.date} 근태 기록을 삭제할까요?`)) return;
    try {
      await deleteStaffAttendance(record.id);
      toast.success("근태 기록이 삭제됐습니다.");
      if (editTarget?.id === record.id) resetForm();
    } catch {
      toast.error("근태 기록 삭제 중 오류가 발생했습니다.");
    }
  }

  return (
    <div className="space-y-6">
      <SettingsPanelHeader
        title="직원 근태 관리"
        description="연차, 반차, 병가, 공가를 기록하고 연차 잔여를 확인합니다"
        actions={
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setYear((value) => value - 1)}
              aria-label="이전 연도"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </Button>
            <span className="w-16 text-center text-sm font-semibold text-foreground">{year}년</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setYear((value) => value + 1)}
              aria-label="다음 연도"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <div className="space-y-1">
          <span className="settings-label">직원</span>
          <select
            className="settings-select w-full"
            value={selectedStaffId}
            onChange={(event) => { setSelectedStaffId(event.target.value); setEntDirty(false); }}
            disabled={staffUsers.length === 0}
            aria-label="직원"
          >
            {staffUsers.length === 0 ? (
              <option value="">등록된 직원이 없습니다</option>
            ) : (
              staffUsers.map((user) => (
                <option key={user.uid} value={user.uid}>
                  {user.name}{user.isActive ? "" : " (비활성)"}
                </option>
              ))
            )}
          </select>
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
              className="w-3.5 h-3.5 rounded accent-primary"
            />
            비활성(퇴사) 직원 포함 — 과거 근태 조회용
          </label>
        </div>
        <div className="space-y-1">
          <span className="settings-label">연차 부여 (일)</span>
          <div className="flex gap-1.5">
            <input
              type="number"
              min={0}
              step={0.5}
              value={annualEntitlement}
              onChange={(event) => { setAnnualEntitlement(Number(event.target.value)); setEntDirty(true); }}
              className="settings-input"
              aria-label="연차 부여 일수"
            />
            <Button
              type="button"
              size="sm"
              variant={entDirty ? "primary" : "outline"}
              disabled={!entDirty || entSaving || !selectedStaffId}
              onClick={async () => {
                setEntSaving(true);
                try {
                  await saveStaffLeaveEntitlement(selectedStaffId, annualEntitlement);
                  setEntDirty(false);
                  toast.success("연차 부여일수를 저장했습니다.");
                } catch {
                  toast.error("연차 부여일수 저장에 실패했습니다.");
                } finally {
                  setEntSaving(false);
                }
              }}
            >
              {entSaving ? "저장 중..." : "저장"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">직원별로 저장되어 새로고침해도 유지됩니다.</p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-border p-3">
          <p className="settings-label">사용 연차</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{stats.usedAnnualLeave}일</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="settings-label">잔여 연차</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{stats.remainingAnnualLeave}일</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="settings-label">병가</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{stats.countsByType.sick}건</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="settings-label">공가</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{stats.countsByType.official}건</p>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-muted/40 p-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end">
          <label className="space-y-1">
            <span className="settings-label">일자</span>
            <input
              type="date"
              className="settings-input"
              value={form.date}
              onChange={(event) => setForm((value) => ({ ...value, date: event.target.value }))}
            />
          </label>
          <label className="space-y-1">
            <span className="settings-label">구분</span>
            <select
              className="settings-select w-full"
              value={form.type}
              onChange={(event) => setForm((value) => ({ ...value, type: event.target.value as StaffAttendanceType }))}
            >
              {STAFF_ATTENDANCE_TYPES.map((type) => (
                <option key={type} value={type}>{STAFF_ATTENDANCE_TYPE_LABELS[type]}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="settings-label">메모</span>
            <input
              className="settings-input"
              value={form.note}
              onChange={(event) => setForm((value) => ({ ...value, note: event.target.value }))}
              placeholder="사유 또는 참고 사항"
            />
          </label>
          <div className="flex gap-2">
            {editTarget && (
              <Button type="button" variant="secondary" size="sm" onClick={resetForm}>
                취소
              </Button>
            )}
            <Button type="button" size="sm" onClick={handleSave} disabled={saving || !selectedStaff}>
              {saving ? "저장 중..." : editTarget ? "수정" : "추가"}
            </Button>
          </div>
        </div>
      </div>

      <div className="border border-border rounded-xl overflow-hidden">
        {selectedRecords.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            {year}년에 등록된 근태 기록이 없습니다.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {selectedRecords.map((record) => (
              <div key={record.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">{record.date}</span>
                    <span className="rounded-md border border-border bg-background px-2 py-0.5 text-xs font-medium text-foreground">
                      {STAFF_ATTENDANCE_TYPE_LABELS[record.type]}
                    </span>
                  </div>
                  {record.note && (
                    <p className="mt-1 text-sm text-muted-foreground truncate">{record.note}</p>
                  )}
                </div>
                <div className="flex gap-2 self-start sm:self-center">
                  <Button type="button" variant="outline" size="sm" onClick={() => openEdit(record)}>
                    수정
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => handleDelete(record)}>
                    삭제
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
