"use client";
import { useEffect, useMemo, useState } from "react";
import {
  subscribeAssignableWorkers,
  subscribeClients,
  subscribeInactiveClients,
  saveClient,
  deleteClient,
  hardDeleteClient,
  subscribeStaffAndWorkers,
} from "@/services/settings.service";
import { useAuth } from "@/lib/auth-context";
import { getAssignedClients } from "@/utils/permissions";
import { hasRole, primaryRole } from "@/utils/roles";
import { getClientLimitChips } from "@/utils/clientLimitsView";
import { getDayActivityExtendedHours } from "@/utils/clientLimits";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { SettingsPanelHeader } from "@/components/settings/SettingsPanelHeader";
import { SERVICES, SERVICE_COLORS, ROLE_LABELS } from "@/constants";
import { parseClientsFromCSV, generateClientTemplate, type ParsedClient, type ParseError } from "@/utils/csv-parser";
import toast from "react-hot-toast";
import type { Client, AppUser } from "@/types";

function ServiceLimitModal({
  client,
  onClose,
}: {
  client: Client;
  onClose: () => void;
}) {
  // 활동지원: 바우처별 개별 입력 (복지부만 이월)
  const [voucher, setVoucher] = useState({
    복지부: client.활동지원Voucher?.복지부 !== undefined ? String(client.활동지원Voucher.복지부) : "",
    서울시: client.활동지원Voucher?.서울시 !== undefined ? String(client.활동지원Voucher.서울시) : "",
    지역구: client.활동지원Voucher?.지역구 !== undefined ? String(client.활동지원Voucher.지역구) : "",
  });

  // 복지부 이월 설정
  const [carryoverStartMonth, setCarryoverStartMonth] = useState<string>(
    client.활동지원CarryoverStartMonth !== undefined ? String(client.활동지원CarryoverStartMonth) : "1",
  );
  const [initialCarryover, setInitialCarryover] = useState<string>(
    client.활동지원InitialCarryover !== undefined ? String(client.활동지원InitialCarryover) : "",
  );

  // 주간활동 한도
  const [dayActivityLimit, setDayActivityLimit] = useState(
    client.serviceLimits?.["주간활동"] !== undefined ? String(client.serviceLimits["주간활동"]) : ""
  );

  // 주간활동 확장형: 설정한 시간만큼 활동지원 월 한도에서 자동 차감
  const [dayActivityExtended, setDayActivityExtended] = useState(
    client.주간활동ExtendedHours !== undefined
  );
  const [dayActivityExtendedHours, setDayActivityExtendedHours] = useState(
    client.주간활동ExtendedHours !== undefined ? String(client.주간활동ExtendedHours) : ""
  );

  // 장기요양: 등급 + 월 급여 한도 + 서비스별 시간 한도
  const LTC_SERVICES = ["방문요양", "데이케어", "방문목욕"] as const;
  const LTC_GRADES = ["1등급", "2등급", "3등급", "4등급", "5등급", "인지지원등급"] as const;
  const [ltcGrade, setLtcGrade] = useState<string>(client.장기요양Grade ?? "");
  const [ltcAmount, setLtcAmount] = useState<string>(
    client.장기요양MonthlyAmount !== undefined ? String(client.장기요양MonthlyAmount) : "",
  );
  const [ltcLimits, setLtcLimits] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    LTC_SERVICES.forEach((s) => {
      init[s] = client.serviceLimits?.[s] !== undefined ? String(client.serviceLimits[s]) : "";
    });
    return init;
  });

  // 그 외 서비스 한도 (활동지원·주간활동·장기요양 3종 제외)
  const OTHER_SERVICES = SERVICES.filter(
    (s) => s !== "활동지원" && s !== "주간활동" && !LTC_SERVICES.includes(s as typeof LTC_SERVICES[number]),
  );
  const [limits, setLimits] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    OTHER_SERVICES.forEach((s) => {
      init[s] = client.serviceLimits?.[s] !== undefined ? String(client.serviceLimits[s]) : "";
    });
    return init;
  });

  const [careCoachAnnual, setCareCoachAnnual] = useState<string>(
    client.돌봄코치AnnualLimit !== undefined ? String(client.돌봄코치AnnualLimit) : "",
  );

  // 필드 단위 검증 오류 (키: voucher-복지부, dayActivity, limit-시니어 등)
  const [errors, setErrors] = useState<Record<string, string>>({});

  const parseH = (v: string) => (v.trim() === "" ? undefined : Number(v.trim()));
  const parseAmt = (v: string) => (v.trim() === "" ? undefined : Number(v.trim().replace(/,/g, "")));

  const handleSave = async () => {
    // 필드 단위 검증 — 오류는 모아서 해당 입력 밑에 표시
    const errs: Record<string, string> = {};

    // 활동지원 바우처 파싱
    const voucherParsed: { 복지부?: number; 서울시?: number; 지역구?: number } = {};
    for (const k of ["복지부", "서울시", "지역구"] as const) {
      const n = parseH(voucher[k]);
      if (n !== undefined) {
        if (isNaN(n) || n < 0) { errs[`voucher-${k}`] = "올바른 시간을 입력해주세요."; continue; }
        voucherParsed[k] = n;
      }
    }
    const activityTotal = Object.values(voucherParsed).reduce((s, v) => s + (v ?? 0), 0);

    // 주간활동 한도 파싱
    const dayN = parseH(dayActivityLimit);
    if (dayN !== undefined && (isNaN(dayN) || dayN < 0)) {
      errs["dayActivity"] = "올바른 시간을 입력해주세요.";
    }

    // 주간활동 확장형 파싱 (체크 시 시간 필수)
    const dayExtN = dayActivityExtended ? parseH(dayActivityExtendedHours) : undefined;
    if (dayActivityExtended && (dayExtN === undefined || isNaN(dayExtN) || dayExtN < 0)) {
      errs["dayActivityExtended"] = "확장형 시간을 입력해주세요.";
    }

    // 장기요양 금액 파싱
    const ltcAmountN = parseAmt(ltcAmount);
    if (ltcAmountN !== undefined && (isNaN(ltcAmountN) || ltcAmountN < 0)) {
      errs["ltcAmount"] = "올바른 금액을 입력해주세요.";
    }

    // 서비스 한도 통합
    const serviceLimits: Record<string, number> = {};
    if (activityTotal > 0) serviceLimits["활동지원"] = activityTotal;
    if (dayN !== undefined && !errs["dayActivity"]) serviceLimits["주간활동"] = dayN;
    for (const s of LTC_SERVICES) {
      const n = parseH(ltcLimits[s]);
      if (n !== undefined) {
        if (isNaN(n) || n < 0) { errs[`limit-${s}`] = "올바른 시간을 입력해주세요."; continue; }
        serviceLimits[s] = n;
      }
    }
    for (const s of OTHER_SERVICES) {
      const n = parseH(limits[s]);
      if (n !== undefined) {
        if (isNaN(n) || n < 0) {
          errs[`limit-${s}`] = s === "시니어" ? "올바른 회차를 입력해주세요." : "올바른 시간을 입력해주세요.";
          continue;
        }
        if (s === "시니어" && !Number.isInteger(n)) {
          errs[`limit-${s}`] = "정수만 입력 가능합니다.";
          continue;
        }
        serviceLimits[s] = n;
      }
    }

    // 돌봄코치 연간 한도
    const annualN = parseH(careCoachAnnual);
    if (annualN !== undefined && (isNaN(annualN) || annualN < 0)) {
      errs["careCoachAnnual"] = "올바른 시간을 입력해주세요.";
    }

    // 복지부 이월 설정 파싱
    const carryoverStartMonthN = parseInt(carryoverStartMonth, 10);
    const initialCarryoverN = parseH(initialCarryover);
    if (initialCarryoverN !== undefined && (isNaN(initialCarryoverN) || initialCarryoverN < 0)) {
      errs["initialCarryover"] = "올바른 시간을 입력해주세요.";
    }

    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      toast.error("입력값을 확인해주세요.");
      return;
    }

    try {
      const updates: Partial<Client> = { serviceLimits };
      const deleteFields: string[] = [];
      if (Object.keys(voucherParsed).length > 0) {
        updates["활동지원Voucher"] = voucherParsed;
      } else {
        deleteFields.push("활동지원Voucher");
      }
      updates["활동지원CarryoverStartMonth"] = carryoverStartMonthN;
      if (initialCarryoverN !== undefined) {
        updates["활동지원InitialCarryover"] = initialCarryoverN;
      } else {
        deleteFields.push("활동지원InitialCarryover");
      }
      if (dayActivityExtended && dayExtN !== undefined) {
        updates["주간활동ExtendedHours"] = dayExtN;
      } else {
        deleteFields.push("주간활동ExtendedHours");
      }
      if (ltcGrade) {
        updates["장기요양Grade"] = ltcGrade;
      } else {
        deleteFields.push("장기요양Grade");
      }
      if (ltcAmountN !== undefined) {
        updates["장기요양MonthlyAmount"] = ltcAmountN;
      } else {
        deleteFields.push("장기요양MonthlyAmount");
      }
      if (annualN !== undefined) {
        updates["돌봄코치AnnualLimit"] = annualN;
      } else {
        deleteFields.push("돌봄코치AnnualLimit");
      }
      await saveClient(updates, client.id, { deleteFields });
      toast.success("한도가 저장됐습니다.");
      onClose();
    } catch (e) {
      const msg = e instanceof Error && e.message ? e.message : "";
      toast.error(msg ? `저장 실패: ${msg}` : "저장 중 오류 발생");
    }
  };

  const hasCareCoachLimit = limits["돌봄코치"].trim() !== "";

  return (
    <Modal isOpen onClose={onClose} title={`${client.name} — 서비스별 월 한도`}>
      <div className="space-y-2">
        <p className="text-xs text-gray-500 mb-3">비워두면 해당 서비스는 한도 없이 표시됩니다.</p>

        {/* 활동지원: 바우처별 개별 입력 */}
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: SERVICE_COLORS["활동지원"] }} />
            <span className="text-sm text-gray-700">활동지원</span>
            {activityTotalDisplay(voucher) > 0 && (
              <span className="text-xs text-gray-400 ml-auto">총 {activityTotalDisplay(voucher)}h</span>
            )}
          </div>
          <div className="ml-4 space-y-1">
            {(["복지부", "서울시", "지역구"] as const).map((t) => (
              <div key={t}>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-500 w-14">{t}{t === "복지부" ? " ↺" : ""}</span>
                  <input
                    type="number" min="0"
                    value={voucher[t]}
                    onChange={(e) => setVoucher((v) => ({ ...v, [t]: e.target.value }))}
                    placeholder="—"
                    aria-invalid={errors[`voucher-${t}`] ? "true" : undefined}
                    className={`border rounded px-2 py-1 text-xs w-20 text-right ${errors[`voucher-${t}`] ? "border-destructive" : ""}`}
                  />
                  <span className="text-xs text-gray-400">h</span>
                </div>
                {errors[`voucher-${t}`] && <p className="form-error ml-16">{errors[`voucher-${t}`]}</p>}
              </div>
            ))}
          </div>

          {/* 복지부 이월 설정 */}
          <div className="ml-4 mt-2 pt-2 border-t border-gray-200 space-y-1">
            <div className="text-xs text-gray-600 font-medium mb-1">복지부 이월 설정</div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500 w-14">시작월</span>
              <select
                value={carryoverStartMonth}
                onChange={(e) => setCarryoverStartMonth(e.target.value)}
                className="border rounded px-2 py-1 text-xs flex-1"
              >
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => (
                  <option key={m} value={m}>
                    {m}월
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500 w-14">시작값</span>
              <input
                type="number" min="0" step="0.5"
                value={initialCarryover}
                onChange={(e) => setInitialCarryover(e.target.value)}
                placeholder="—"
                aria-invalid={errors["initialCarryover"] ? "true" : undefined}
                className={`border rounded px-2 py-1 text-xs flex-1 text-right ${errors["initialCarryover"] ? "border-destructive" : ""}`}
              />
              <span className="text-xs text-gray-400">h</span>
            </div>
            {errors["initialCarryover"] && <p className="form-error ml-16">{errors["initialCarryover"]}</p>}
          </div>
        </div>

        {/* 주간활동 */}
        <div>
          <div className="flex items-center gap-3">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: SERVICE_COLORS["주간활동"] }} />
            <span className="text-sm text-gray-700 flex-1">주간활동</span>
            <div className="flex items-center gap-1">
              <input
                type="number" min="0"
                value={dayActivityLimit}
                onChange={(e) => setDayActivityLimit(e.target.value)}
                placeholder="—"
                aria-invalid={errors["dayActivity"] ? "true" : undefined}
                className={`border rounded px-2 py-1 text-sm w-20 text-right ${errors["dayActivity"] ? "border-destructive" : ""}`}
              />
              <span className="text-xs text-gray-400">h</span>
            </div>
          </div>
          {errors["dayActivity"] && <p className="form-error text-right">{errors["dayActivity"]}</p>}
          <div className="ml-4 mt-1.5 flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
              <input
                type="checkbox"
                checked={dayActivityExtended}
                onChange={(e) => setDayActivityExtended(e.target.checked)}
                className="w-3.5 h-3.5 rounded"
              />
              확장형
            </label>
            {dayActivityExtended && (
              <>
                <input
                  type="number" min="0" step="0.5"
                  value={dayActivityExtendedHours}
                  onChange={(e) => setDayActivityExtendedHours(e.target.value)}
                  placeholder="—"
                  aria-invalid={errors["dayActivityExtended"] ? "true" : undefined}
                  className={`border rounded px-2 py-1 text-xs w-20 text-right ${errors["dayActivityExtended"] ? "border-destructive" : ""}`}
                />
                <span className="text-xs text-gray-400">h</span>
                <span className="text-xs text-muted-foreground">활동지원 한도에서 차감</span>
              </>
            )}
          </div>
          {errors["dayActivityExtended"] && <p className="form-error ml-4">{errors["dayActivityExtended"]}</p>}
        </div>

        {/* 장기요양: 등급 + 월 급여 한도 + 서비스별 시간 */}
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="w-2 h-2 rounded-full shrink-0 bg-emerald-500" />
            <span className="text-sm text-gray-700 flex-1">장기요양</span>
          </div>
          <div className="ml-4 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500 w-14">등급</span>
              <select
                value={ltcGrade}
                onChange={(e) => setLtcGrade(e.target.value)}
                className="border rounded px-2 py-1 text-xs flex-1"
              >
                <option value="">선택 안 함</option>
                {LTC_GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500 w-14">월 한도</span>
              <input
                type="number" min="0"
                value={ltcAmount}
                onChange={(e) => setLtcAmount(e.target.value)}
                placeholder="—"
                aria-invalid={errors["ltcAmount"] ? "true" : undefined}
                className={`border rounded px-2 py-1 text-xs w-32 text-right ${errors["ltcAmount"] ? "border-destructive" : ""}`}
              />
              <span className="text-xs text-gray-400">원</span>
            </div>
            {errors["ltcAmount"] && <p className="form-error ml-16">{errors["ltcAmount"]}</p>}
            {LTC_SERVICES.map((s) => (
              <div key={s}>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: SERVICE_COLORS[s] ?? "#6B7280" }} />
                  <span className="text-xs text-gray-600 w-12">{s}</span>
                  <input
                    type="number" min="0"
                    value={ltcLimits[s]}
                    onChange={(e) => setLtcLimits((l) => ({ ...l, [s]: e.target.value }))}
                    placeholder="—"
                    aria-invalid={errors[`limit-${s}`] ? "true" : undefined}
                    className={`border rounded px-2 py-1 text-xs w-20 text-right ${errors[`limit-${s}`] ? "border-destructive" : ""}`}
                  />
                  <span className="text-xs text-gray-400">h</span>
                </div>
                {errors[`limit-${s}`] && <p className="form-error ml-16">{errors[`limit-${s}`]}</p>}
              </div>
            ))}
          </div>
        </div>

        {/* 그 외 서비스 */}
        {OTHER_SERVICES.map((s) => (
          <div key={s}>
            <div className="flex items-center gap-3">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: SERVICE_COLORS[s] ?? "#6B7280" }} />
              <span className="text-sm text-gray-700 flex-1">{s}</span>
              <div className="flex items-center gap-1">
                <input
                  type="number" min="0" step={s === "시니어" ? "1" : "0.1"}
                  value={limits[s]}
                  onChange={(e) => setLimits((l) => ({ ...l, [s]: e.target.value }))}
                  placeholder="—"
                  aria-invalid={errors[`limit-${s}`] ? "true" : undefined}
                  className={`border rounded px-2 py-1 text-sm w-20 text-right ${errors[`limit-${s}`] ? "border-destructive" : ""}`}
                />
                <span className="text-xs text-gray-400">{s === "시니어" ? "회" : "h"}</span>
              </div>
            </div>
            {errors[`limit-${s}`] && <p className="form-error text-right">{errors[`limit-${s}`]}</p>}
            {s === "돌봄코치" && hasCareCoachLimit && (
              <div className="ml-5 mt-1.5 flex items-center gap-2">
                <span className="text-xs text-gray-500">연간 풀:</span>
                <input
                  type="number" min="0"
                  value={careCoachAnnual}
                  onChange={(e) => setCareCoachAnnual(e.target.value)}
                  placeholder="240"
                  aria-invalid={errors["careCoachAnnual"] ? "true" : undefined}
                  className={`border rounded px-2 py-1 text-xs w-20 text-right ${errors["careCoachAnnual"] ? "border-destructive" : ""}`}
                />
                <span className="text-xs text-gray-400">h</span>
              </div>
            )}
            {s === "돌봄코치" && errors["careCoachAnnual"] && <p className="form-error ml-5">{errors["careCoachAnnual"]}</p>}
          </div>
        ))}

        <div className="flex justify-end gap-2 pt-3 border-t mt-3">
          <Button variant="secondary" size="sm" onClick={onClose}>취소</Button>
          <Button size="sm" onClick={handleSave}>저장</Button>
        </div>
      </div>
    </Modal>
  );
}

function activityTotalDisplay(v: { 복지부: string; 서울시: string; 지역구: string }): number {
  return (Number(v.복지부) || 0) + (Number(v.서울시) || 0) + (Number(v.지역구) || 0);
}

function getRoleLabel(role: string): string {
  if (role === "staff") return "사회복지사";
  if (role === "worker") return "지원인력";
  if (role === "coach") return "주거코치";
  if (role === "admin") return "관리자";
  return role;
}

function AssignedStaffModal({
  client,
  onClose,
}: {
  client: Client;
  onClose: () => void;
}) {
  const { isAdmin } = useAuth();
  const [staffList, setStaffList] = useState<AppUser[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set(client.assignedStaffIds || []));
  const isAdminUser = isAdmin();

  useEffect(() => {
    return isAdminUser ? subscribeStaffAndWorkers(setStaffList) : subscribeAssignableWorkers(setStaffList);
  }, [isAdminUser]);

  // staff는 worker만 선택 가능 (겸직 포함 — worker 역할 보유자)
  const selectableStaffList = useMemo(
    () => isAdminUser ? staffList : staffList.filter((u) => hasRole(u, "worker")),
    [isAdminUser, staffList],
  );

  const handleSave = async () => {
    // staff는 worker 배정만 변경하며, 기존 비-worker 배정은 보존한다.
    const editableWorkerIds = new Set(staffList.filter((user) => hasRole(user, "worker")).map((user) => user.uid));
    const retainedAssignments = client.assignedStaffIds.filter((uid) => !editableWorkerIds.has(uid));
    const savingUsers = isAdminUser
      ? Array.from(selected)
      : [
          ...retainedAssignments,
          ...Array.from(selected).filter((uid) => editableWorkerIds.has(uid)),
        ];

    try {
      await saveClient({ assignedStaffIds: savingUsers }, client.id);
      toast.success("담당자가 저장됐습니다.");
      onClose();
    } catch {
      toast.error("저장 중 오류 발생");
    }
  };

  const toggleUser = (uid: string) => {
    const newSelected = new Set(selected);
    if (newSelected.has(uid)) {
      newSelected.delete(uid);
    } else {
      newSelected.add(uid);
    }
    setSelected(newSelected);
  };

  // 역할별로 그룹화. 겸직자(예: 주거코치+지원인력)는 이 모달의 배정 맥락(지원인력 담당)에
  // 맞춰 worker 보유 시 "지원인력" 그룹으로 묶어 표시한다(대표 역할로만 묶으면 누락되어 보임).
  const groupedStaff = selectableStaffList.reduce((acc, u) => {
    const role = hasRole(u, "worker") ? "worker" : (primaryRole(u) ?? "worker");
    if (!acc[role]) acc[role] = [];
    acc[role].push(u);
    return acc;
  }, {} as Record<string, AppUser[]>);

  const roleOrder = ["staff", "worker", "coach", "admin"];
  const sortedRoles = Object.keys(groupedStaff).sort((a, b) => roleOrder.indexOf(a) - roleOrder.indexOf(b));

  return (
    <Modal isOpen onClose={onClose} title={`${client.name} — 담당자 설정`}>
      <div className="space-y-4 max-h-96 overflow-y-auto">
        {selectableStaffList.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">담당자로 설정할 사용자가 없습니다.</p>
        ) : (
          sortedRoles.map((role) => (
            <div key={role}>
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">
                {getRoleLabel(role)}
              </p>
              <div className="flex flex-wrap gap-2">
                {groupedStaff[role].map((u) => {
                  const isSelected = selected.has(u.uid);
                  return (
                    <button
                      key={u.uid}
                      onClick={() => toggleUser(u.uid)}
                      className={`
                        px-3 py-2 rounded-lg text-sm font-medium transition-all duration-150 border
                        ${isSelected 
                          ? "bg-primary text-primary-foreground border-primary shadow-sm" 
                          : "bg-card text-foreground border-border hover:border-primary/50 hover:bg-muted"
                        }
                      `}
                    >
                      {u.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="flex justify-end gap-2 pt-3 border-t mt-3">
        <Button variant="secondary" size="sm" onClick={onClose}>취소</Button>
        <Button size="sm" onClick={handleSave}>저장</Button>
      </div>
    </Modal>
  );
}

// 관리자 전용: 이름 클릭 시 대상자 수정 허브(이름·담당자·한도 + 삭제)
function ClientEditModal({
  client,
  onClose,
  onOpenStaff,
  onOpenLimit,
}: {
  client: Client;
  onClose: () => void;
  onOpenStaff: () => void;
  onOpenLimit: () => void;
}) {
  const [name, setName] = useState(client.name);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleRename = async () => {
    const trimmed = name.trim();
    if (!trimmed) { toast.error("이름을 입력해주세요."); return; }
    if (trimmed === client.name) { onClose(); return; }
    setSaving(true);
    try {
      await saveClient({ name: trimmed }, client.id);
      toast.success("이름이 변경됐습니다.");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "변경 실패");
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivate = async () => {
    if (!confirm(`"${client.name}"을(를) 비활성화하시겠습니까? 근무 이력은 보존됩니다.`)) return;
    setDeleting(true);
    try {
      await deleteClient(client.id);
      toast.success("비활성화됐습니다.");
      onClose();
    } catch {
      toast.error("오류가 발생했습니다.");
    } finally {
      setDeleting(false);
    }
  };

  const handleHardDelete = async () => {
    if (!confirm(`"${client.name}"을(를) 완전히 삭제하시겠습니까? 되돌릴 수 없습니다.`)) return;
    setDeleting(true);
    try {
      await hardDeleteClient(client.id);
      toast.success("완전히 삭제됐습니다.");
      onClose();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "삭제 실패";
      toast.error(msg === "client-has-records"
        ? "근무·할일·패턴 이력이 있어 완전 삭제할 수 없습니다. 대신 비활성화하세요."
        : msg);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="대상자 수정">
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">이름</label>
          <div className="flex gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleRename()}
              className="settings-input flex-1"
            />
            <Button size="sm" onClick={handleRename} disabled={saving}>{saving ? "저장 중..." : "이름 저장"}</Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" variant="secondary" onClick={onOpenStaff}>담당자 설정</Button>
          <Button size="sm" variant="secondary" onClick={onOpenLimit}>한도·서비스 설정</Button>
        </div>

        <div className="pt-3 border-t border-border space-y-2">
          <p className="text-xs font-medium text-muted-foreground">삭제</p>
          <div className="flex gap-2">
            <button
              onClick={handleDeactivate}
              disabled={deleting}
              className="flex-1 text-xs px-3 py-2 rounded-lg border border-border text-foreground hover:bg-muted disabled:opacity-50 transition-colors"
            >
              비활성화 (이력 보존)
            </button>
            <button
              onClick={handleHardDelete}
              disabled={deleting}
              className="flex-1 text-xs px-3 py-2 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 disabled:opacity-50 transition-colors"
            >
              완전 삭제
            </button>
          </div>
          <p className="text-xs text-muted-foreground">완전 삭제는 근무·할일·패턴 이력이 전혀 없을 때만 가능합니다(잘못 추가한 대상자 정리용).</p>
        </div>
      </div>
    </Modal>
  );
}

const fmtH = (n: number) => (n % 1 === 0 ? String(n) : n.toFixed(1));

const MONTH_LABEL = (m: number) => `${m}월`;
const LTC_DETAIL_SERVICES = ["방문요양", "데이케어", "방문목욕"] as const;

/** 서비스 색점 */
function Dot({ service }: { service: string }) {
  return (
    <span
      className="w-2 h-2 rounded-full shrink-0"
      style={{ backgroundColor: SERVICE_COLORS[service] ?? "#6B7280" }}
    />
  );
}

/** 행에 항상 표시하는 서비스·한도 칩 줄 */
function LimitChips({ client }: { client: Client }) {
  const chips = getClientLimitChips(client);
  if (chips.length === 0) {
    return <span className="text-xs text-muted-foreground/70">한도 미설정</span>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {chips.map((c) => (
        <span
          key={c.service}
          className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-xs text-foreground"
        >
          <Dot service={c.service} />
          {c.service} {fmtH(c.value)}{c.unit}
        </span>
      ))}
    </div>
  );
}

/** 펼쳤을 때 보이는 담당자(역할별) + 한도 상세 — 모두 읽기 전용 */
function ClientInlineDetail({ client, staffList }: { client: Client; staffList: AppUser[] }) {
  const userByUid = new Map(staffList.map((u) => [u.uid, u]));
  const assigned = (client.assignedStaffIds ?? [])
    .map((uid) => userByUid.get(uid))
    .filter((u): u is AppUser => !!u);
  const groupRole = (u: AppUser) =>
    hasRole(u, "worker") ? "worker" : hasRole(u, "staff") ? "staff" : hasRole(u, "coach") ? "coach" : "admin";
  const roleOrder = ["staff", "worker", "coach", "admin"] as const;
  const groupedStaff = roleOrder
    .map((role) => ({ role, names: assigned.filter((u) => groupRole(u) === role).map((u) => u.name) }))
    .filter((g) => g.names.length > 0);

  const voucher = client.활동지원Voucher;
  const voucherEntries = voucher
    ? (["복지부", "서울시", "지역구"] as const).filter((k) => typeof voucher[k] === "number" && (voucher[k] as number) > 0)
    : [];
  const extended = getDayActivityExtendedHours(client);
  const carryStartMonth = client.활동지원CarryoverStartMonth;
  const carryInitial = client.활동지원InitialCarryover;
  const hasCarryover = (carryStartMonth !== undefined && carryStartMonth !== 1) || (carryInitial !== undefined && carryInitial > 0);

  const activityTotal = client.serviceLimits?.["활동지원"];
  const dayActivity = client.serviceLimits?.["주간활동"];

  const ltcRows: { s: string; v: number }[] = [];
  for (const s of LTC_DETAIL_SERVICES) {
    const v = client.serviceLimits?.[s];
    if (typeof v === "number") ltcRows.push({ s, v });
  }
  const hasLtc = !!client.장기요양Grade || client.장기요양MonthlyAmount !== undefined || ltcRows.length > 0;

  const otherRows: { s: string; v: number }[] = [];
  for (const s of ["시니어", "돌봄코치", "일용근로", "자부담"] as const) {
    const v = client.serviceLimits?.[s];
    if (typeof v === "number" && v > 0) otherRows.push({ s, v });
  }

  const hasAnyLimit =
    activityTotal !== undefined || dayActivity !== undefined || hasLtc || otherRows.length > 0;

  return (
    <div className="mt-3 pt-3 border-t border-border space-y-3 text-xs">
      {/* 담당자 */}
      <div>
        <p className="font-medium text-muted-foreground mb-1">담당자</p>
        {groupedStaff.length === 0 ? (
          <p className="text-muted-foreground/70">담당자 미지정</p>
        ) : (
          <div className="space-y-0.5">
            {groupedStaff.map((g) => (
              <div key={g.role} className="flex gap-2">
                <span className="text-muted-foreground w-16 shrink-0">{ROLE_LABELS[g.role]}</span>
                <span className="text-foreground">{g.names.join(", ")}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 서비스·한도 */}
      <div>
        <p className="font-medium text-muted-foreground mb-1">서비스·한도</p>
        {!hasAnyLimit ? (
          <p className="text-muted-foreground/70">한도 미설정</p>
        ) : (
          <div className="space-y-1.5">
            {/* 활동지원 */}
            {activityTotal !== undefined && (
              <div>
                <div className="flex items-center gap-1.5">
                  <Dot service="활동지원" />
                  <span className="text-foreground">활동지원</span>
                  <span className="ml-auto font-medium text-foreground">{fmtH(activityTotal)}h</span>
                </div>
                {voucherEntries.length > 0 && (
                  <p className="ml-3.5 text-muted-foreground">
                    {voucherEntries.map((k) => `${k} ${fmtH(voucher![k] as number)}h${k === "복지부" ? " ↺" : ""}`).join(" · ")}
                  </p>
                )}
                {hasCarryover && (
                  <p className="ml-3.5 text-blue-500">
                    복지부 이월 {carryStartMonth !== undefined ? `${MONTH_LABEL(carryStartMonth)} 시작` : ""}
                    {carryInitial !== undefined && carryInitial > 0 ? ` · 시작값 ${fmtH(carryInitial)}h` : ""}
                  </p>
                )}
                {extended > 0 && (
                  <p className="ml-3.5 text-violet-500">주간활동 확장형 {fmtH(extended)}h 차감</p>
                )}
              </div>
            )}

            {/* 주간활동 */}
            {dayActivity !== undefined && (
              <div className="flex items-center gap-1.5">
                <Dot service="주간활동" />
                <span className="text-foreground">주간활동</span>
                <span className="ml-auto font-medium text-foreground">{fmtH(dayActivity)}h</span>
              </div>
            )}

            {/* 장기요양 */}
            {hasLtc && (
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full shrink-0 bg-emerald-500" />
                  <span className="text-foreground">장기요양</span>
                  {(client.장기요양Grade || client.장기요양MonthlyAmount !== undefined) && (
                    <span className="ml-auto text-muted-foreground">
                      {[
                        client.장기요양Grade || null,
                        client.장기요양MonthlyAmount !== undefined ? `${client.장기요양MonthlyAmount.toLocaleString()}원` : null,
                      ].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </div>
                {ltcRows.map((r) => (
                  <p key={r.s} className="ml-3.5 flex items-center gap-1.5 text-muted-foreground">
                    <Dot service={r.s} />
                    {r.s} {fmtH(r.v)}h
                  </p>
                ))}
              </div>
            )}

            {/* 기타 */}
            {otherRows.map((r) => (
              <div key={r.s} className="flex items-center gap-1.5">
                <Dot service={r.s} />
                <span className="text-foreground">{r.s}</span>
                <span className="ml-auto font-medium text-foreground">
                  {fmtH(r.v)}{r.s === "시니어" ? "회" : "h"}
                </span>
                {r.s === "돌봄코치" && client.돌봄코치AnnualLimit !== undefined && (
                  <span className="text-muted-foreground">(연간 {fmtH(client.돌봄코치AnnualLimit)}h)</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function ClientList() {
  const { user, isAdmin } = useAuth();
  const [clients, setClients] = useState<Client[]>([]);
  const [newName, setNewName] = useState("");
  const [limitTarget, setLimitTarget] = useState<Client | null>(null);
  const [staffTarget, setStaffTarget] = useState<Client | null>(null);
  const [editTarget, setEditTarget] = useState<Client | null>(null);
  const [staffList, setStaffList] = useState<AppUser[]>([]);
  const [showInactive, setShowInactive] = useState(false);
  const [inactiveClients, setInactiveClients] = useState<Client[]>([]);

  // 인원이 많을 때 찾기/축소 — 이름 검색, 담당만 보기(staff), 기본 표시 수 제한
  const [query, setQuery] = useState("");
  const [assignedOnly, setAssignedOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(20);
  const [showCsv, setShowCsv] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const PAGE_SIZE = 20;

  const toggleExpand = (id: string) =>
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // CSV 업로드 상태
  const [csvPreview, setCSVPreview] = useState<ParsedClient[]>([]);
  const [csvErrors, setCSVErrors] = useState<ParseError[]>([]);
  const [csvImporting, setCSVImporting] = useState(false);

  // admin은 모든 클라이언트를 수정 가능, staff는 담당 클라이언트만
  const isAdminUser = isAdmin();
  const assignedClientIdSet = useMemo(
    () => new Set(isAdminUser ? clients.map((c) => c.id) : getAssignedClients(user, clients).map((c) => c.id)),
    [clients, isAdminUser, user],
  );
  const staffNameByUid = useMemo(
    () => new Map(staffList.map((staff) => [staff.uid, staff.name])),
    [staffList],
  );

  // 검색·담당 필터 적용 (이름 부분일치, 담당만 보기)
  const normalizedQuery = query.trim().toLowerCase();
  const filteredClients = useMemo(
    () =>
      clients.filter((c) => {
        if (assignedOnly && !assignedClientIdSet.has(c.id)) return false;
        if (normalizedQuery && !c.name.toLowerCase().includes(normalizedQuery)) return false;
        return true;
      }),
    [clients, assignedOnly, assignedClientIdSet, normalizedQuery],
  );
  // 기본 축소: filteredClients의 앞 visibleCount명만 노출, 나머지는 "더 보기"
  const visibleClients = filteredClients.slice(0, visibleCount);
  const hiddenCount = filteredClients.length - visibleClients.length;

  // 검색/필터가 바뀌면 다시 처음부터(20명) 보여준다
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [normalizedQuery, assignedOnly]);

  useEffect(() => {
    return subscribeClients(setClients);
  }, []);

  useEffect(() => {
    return isAdminUser ? subscribeStaffAndWorkers(setStaffList) : subscribeAssignableWorkers(setStaffList);
  }, [isAdminUser]);

  useEffect(() => {
    if (!isAdminUser || !showInactive) {
      setInactiveClients([]);
      return;
    }
    return subscribeInactiveClients(setInactiveClients);
  }, [isAdminUser, showInactive]);

  const handleReactivate = async (id: string, name: string) => {
    try {
      await saveClient({ isActive: true }, id);
      toast.success(`"${name}"을(를) 복구했습니다.`);
    } catch {
      toast.error("복구 중 오류가 발생했습니다.");
    }
  };

  const handleHardDeleteInactive = async (id: string, name: string) => {
    if (!confirm(`"${name}"을(를) 완전히 삭제하시겠습니까? 되돌릴 수 없습니다.`)) return;
    try {
      await hardDeleteClient(id);
      toast.success("완전히 삭제됐습니다.");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "삭제 실패";
      toast.error(msg === "client-has-records"
        ? "근무·할일·패턴 이력이 있어 완전 삭제할 수 없습니다."
        : msg);
    }
  };

  const handleCSVFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const existingNames = clients.map((c) => c.name);
      const { valid, errors } = parseClientsFromCSV(text, existingNames);
      setCSVPreview(valid);
      setCSVErrors(errors);

      if (errors.length === 0 && valid.length > 0) {
        toast.success(`${valid.length}개의 대상자가 준비되었습니다.`);
      }
    } catch {
      toast.error("CSV 파일을 읽을 수 없습니다.");
    }
  };

  const handleCSVImport = async () => {
    if (csvPreview.length === 0) {
      toast.error("가져올 대상자가 없습니다.");
      return;
    }

    setCSVImporting(true);
    let successCount = 0;
    const failedItems: { client: ParsedClient; error: string }[] = [];

    for (const client of csvPreview) {
      try {
        await saveClient({ name: client.name, assignedStaffIds: [], isActive: true });
        successCount++;
      } catch (err) {
        failedItems.push({
          client,
          error: err instanceof Error ? err.message : "오류 발생",
        });
      }
    }

    setCSVImporting(false);
    setCSVPreview([]);
    setCSVErrors([]);
    (document.querySelector('input[type="file"][data-csv-client]') as HTMLInputElement).value = "";

    toast.success(`${successCount}개의 대상자가 추가되었습니다.`);
    if (failedItems.length > 0) {
      toast.error(`${failedItems.length}개의 대상자 추가에 실패했습니다.`);
    }
  };

  const downloadTemplate = () => {
    const template = generateClientTemplate();
    const blob = new Blob([template], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "client_template.csv";
    link.click();
  };

  const handleAdd = async () => {
    if (!newName.trim()) return;
    try {
      const clientData = { name: newName.trim(), assignedStaffIds: [], isActive: true };
      await saveClient(clientData);

      setNewName("");
      toast.success("대상자가 추가됐습니다.");
    } catch {
      toast.error("추가 중 오류 발생");
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`"${name}"을(를) 비활성화하시겠습니까?`)) return;
    try {
      await deleteClient(id);

      toast.success("비활성화됐습니다.");
    } catch {
      toast.error("오류가 발생했습니다.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <SettingsPanelHeader
        title="대상자 관리"
        description={`총 ${clients.length}명의 대상자`}
      />

      {isAdminUser && (
        <>
          {/* Add Form */}
          <div className="flex gap-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAdd()}
              placeholder="대상자 이름을 입력하세요"
              className="settings-input flex-1"
            />
            <Button size="sm" onClick={handleAdd}>추가</Button>
          </div>

          {/* CSV Upload (기본 접힘 — 목록을 먼저 보이게) */}
          <div>
          <button
            onClick={() => setShowCsv((v) => !v)}
            className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
            aria-expanded={showCsv}
          >
            <svg className={`w-4 h-4 transition-transform ${showCsv ? "" : "-rotate-90"}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
            CSV 일괄 등록
          </button>
          {showCsv && (
          <div className="mt-2 bg-emerald-50/50 rounded-xl p-4 space-y-3 border border-emerald-200/50">
        <div className="flex items-center justify-end">
          <button
            onClick={downloadTemplate}
            className="text-xs text-emerald-600 hover:underline font-medium"
          >
            템플릿 다운로드
          </button>
        </div>
        <input
          type="file"
          accept=".csv"
          data-csv-client="true"
          onChange={handleCSVFileSelect}
          className="settings-input text-sm file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:bg-emerald-600 file:text-white file:text-xs file:font-medium file:cursor-pointer"
        />

        {csvErrors.length > 0 && (
          <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-3">
            <p className="text-xs font-medium text-destructive mb-1">검증 오류:</p>
            <ul className="text-xs text-destructive/80 space-y-0.5">
              {csvErrors.slice(0, 5).map((err, i) => (
                <li key={i}>줄 {err.lineNumber}: {err.errors.join(", ")}</li>
              ))}
              {csvErrors.length > 5 && <li>... 외 {csvErrors.length - 5}개</li>}
            </ul>
          </div>
        )}

        {csvPreview.length > 0 && (
          <div className="bg-card border border-border rounded-lg p-3 max-h-32 overflow-y-auto">
            <p className="text-xs font-medium text-foreground mb-2">{csvPreview.length}개 대상자 준비됨:</p>
            <div className="flex flex-wrap gap-1">
              {csvPreview.map((c, i) => (
                <span key={i} className="text-xs px-2 py-1 bg-muted rounded-full">{c.name}</span>
              ))}
            </div>
          </div>
        )}

        {csvPreview.length > 0 && (
          <div className="flex gap-2">
            <Button size="sm" onClick={handleCSVImport} disabled={csvImporting}>
              {csvImporting ? "등록 중..." : "일괄 등록"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setCSVPreview([]);
                setCSVErrors([]);
                (document.querySelector('input[type="file"][data-csv-client]') as HTMLInputElement).value = "";
              }}
            >
              취소
            </Button>
          </div>
        )}
          </div>
          )}
          </div>
        </>
      )}

      {/* Client List */}
      <div>
        <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
          <h4 className="settings-label mb-0">대상자 목록</h4>
          <span className="text-xs text-muted-foreground">
            {normalizedQuery || assignedOnly
              ? `${filteredClients.length}명 / 총 ${clients.length}명`
              : `총 ${clients.length}명`}
          </span>
        </div>

        {/* 찾기: 이름 검색 + 담당만 보기(staff) */}
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <div className="relative flex-1 min-w-[180px]">
            <svg
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"
              fill="none" stroke="currentColor" viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
            </svg>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="대상자 이름 검색"
              aria-label="대상자 이름 검색"
              className="settings-input w-full pl-8 pr-8"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="검색어 지우기"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>
          {!isAdminUser && (
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={assignedOnly}
                onChange={(e) => setAssignedOnly(e.target.checked)}
                className="w-3.5 h-3.5 rounded accent-primary"
              />
              담당만 보기
            </label>
          )}
        </div>

        <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden">
          {visibleClients.map((c) => {
            const assignedStaffNames = (c.assignedStaffIds || [])
              .map((uid) => staffNameByUid.get(uid))
              .filter(Boolean)
              .join(", ");
            const isEditable = assignedClientIdSet.has(c.id);
            const isReadonly = !isEditable;
            const isExpanded = expandedIds.has(c.id);

            return (
              <li key={c.id} className={`px-4 py-3 ${isReadonly ? "bg-muted/30" : "bg-card hover:bg-muted/30"} transition-colors`}>
                <div className="flex items-start gap-2">
                  {/* 펼치기 토글 */}
                  <button
                    onClick={() => toggleExpand(c.id)}
                    aria-expanded={isExpanded}
                    aria-label={isExpanded ? "상세 접기" : "상세 펼치기"}
                    className="mt-1 p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
                  >
                    <svg className={`w-4 h-4 transition-transform ${isExpanded ? "" : "-rotate-90"}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  <div className="min-w-0 flex-1">
                    {/* 이름 + 담당 */}
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600 font-medium text-sm shrink-0">
                        {c.name.charAt(0)}
                      </div>
                      <div className="min-w-0">
                        {isAdminUser ? (
                          <button
                            onClick={() => setEditTarget(c)}
                            className="text-sm font-medium text-foreground hover:text-primary hover:underline text-left"
                            title="대상자 수정 (이름·담당자·한도·삭제)"
                          >
                            {c.name}
                          </button>
                        ) : (
                          <span className={`text-sm font-medium ${isReadonly ? "text-muted-foreground" : "text-foreground"}`}>
                            {c.name}
                          </span>
                        )}
                        {assignedStaffNames && (
                          <p className="text-xs text-muted-foreground truncate">담당: {assignedStaffNames}</p>
                        )}
                      </div>
                    </div>

                    {/* 한도 칩 (항상 표시) */}
                    <div className="mt-1.5">
                      <LimitChips client={c} />
                    </div>

                    {/* 펼친 상세 */}
                    {isExpanded && (
                      <>
                        <ClientInlineDetail client={c} staffList={staffList} />
                        <div className="mt-3 flex flex-wrap gap-2">
                          {isAdminUser && (
                            <Button size="sm" variant="secondary" onClick={() => setStaffTarget(c)}>담당자 변경</Button>
                          )}
                          <Button size="sm" variant="secondary" disabled={isReadonly} onClick={() => setLimitTarget(c)}>
                            한도·서비스 수정
                          </Button>
                          {isAdminUser && (
                            <button
                              onClick={() => handleDelete(c.id, c.name)}
                              className="text-xs px-3 py-1.5 rounded-lg border border-destructive/30 text-destructive/80 hover:text-destructive hover:bg-destructive/10 transition-colors"
                            >
                              비활성화
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
          {clients.length === 0 && (
            <li className="px-4 py-8 text-sm text-muted-foreground text-center">등록된 대상자가 없습니다</li>
          )}
          {clients.length > 0 && filteredClients.length === 0 && (
            <li className="px-4 py-8 text-sm text-muted-foreground text-center">검색 결과가 없습니다</li>
          )}
        </ul>

        {hiddenCount > 0 && (
          <button
            onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
            className="mt-2 w-full text-sm text-primary hover:text-primary/80 font-medium py-2 rounded-lg border border-border hover:bg-muted transition-colors"
          >
            더 보기 ({hiddenCount}명 더)
          </button>
        )}
      </div>

      {/* Inactive (deleted) clients — admin recovery / permanent delete */}
      {isAdminUser && (
        <div>
          <button
            onClick={() => setShowInactive((v) => !v)}
            className="text-xs text-muted-foreground hover:text-foreground underline"
          >
            {showInactive ? "비활성 대상자 숨기기" : "비활성(삭제된) 대상자 보기"}
          </button>
          {showInactive && (
            <ul className="mt-2 divide-y divide-border rounded-xl border border-border overflow-hidden">
              {inactiveClients.map((c) => (
                <li key={c.id} className="flex items-center justify-between px-4 py-3 bg-muted/30">
                  <div className="flex items-center gap-3 min-w-0 opacity-70">
                    <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center text-muted-foreground font-medium text-sm shrink-0">
                      {c.name.charAt(0)}
                    </div>
                    <span className="text-sm font-medium text-foreground truncate line-through">{c.name}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      onClick={() => handleReactivate(c.id, c.name)}
                      className="text-xs text-emerald-600 hover:text-emerald-700 transition-colors"
                    >
                      복구
                    </button>
                    <button
                      onClick={() => handleHardDeleteInactive(c.id, c.name)}
                      className="text-xs text-destructive/70 hover:text-destructive transition-colors"
                    >
                      완전 삭제
                    </button>
                  </div>
                </li>
              ))}
              {inactiveClients.length === 0 && (
                <li className="px-4 py-6 text-sm text-muted-foreground text-center">비활성 대상자가 없습니다.</li>
              )}
            </ul>
          )}
        </div>
      )}

      {editTarget && isAdminUser && (
        <ClientEditModal
          client={editTarget}
          onClose={() => setEditTarget(null)}
          onOpenStaff={() => { setStaffTarget(editTarget); setEditTarget(null); }}
          onOpenLimit={() => { setLimitTarget(editTarget); setEditTarget(null); }}
        />
      )}
      {limitTarget && (
        <ServiceLimitModal client={limitTarget} onClose={() => setLimitTarget(null)} />
      )}
      {staffTarget && isAdminUser && (
        <AssignedStaffModal client={staffTarget} onClose={() => setStaffTarget(null)} />
      )}
    </div>
  );
}
