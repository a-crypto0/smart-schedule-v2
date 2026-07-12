// src/components/settings/client/ClientInlineEditor.tsx
// ClientList에서 분리한 대상자 편집 폼(이름·담당자·한도·바우처·이월). 동작 불변.
"use client";
import { useState } from "react";
import { saveClient, deleteClient, hardDeleteClient } from "@/services/settings.service";
import { hasRole } from "@/domain/access/roles";
import { activityTotalDisplay, AssignedStaffView } from "./clientParts";
import { Button } from "@/components/ui/Button";
import { InfoTip } from "@/components/ui/InfoTip";
import { HelpTip } from "@/components/ui/HelpTip";
import { SERVICES, SERVICE_COLORS, ROLE_LABELS } from "@/constants";
import toast from "react-hot-toast";
import type { Client, AppUser } from "@/types";

// 펼친 행에서 바로 편집 — 이름·담당자·한도(+삭제)를 한 폼에서 처리하고 한 번에 저장한다.
// 기존 ServiceLimitModal/AssignedStaffModal/ClientEditModal의 폼·검증·저장 로직을 통합했다.
export function ClientInlineEditor({
  client,
  isAdminUser,
  staffList,
  onClose,
}: {
  client: Client;
  isAdminUser: boolean;
  staffList: AppUser[];
  onClose: () => void;
}) {
  // 이름 (admin) — 클릭해야 수정 (실수 방지)
  const [name, setName] = useState(client.name);
  const [editingName, setEditingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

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

  // 서울시 명절 추가 시간 (명절 달에만 한도에 더함, 이월 없음)
  const [holidayExtraHours, setHolidayExtraHours] = useState<string>(
    client.활동지원명절추가시간 !== undefined ? String(client.활동지원명절추가시간) : "",
  );

  // 자정 분할 정산: 활동지원·자부담 야간가산 일 4h 캡을 자정 기준 날짜별로 나눠 적용
  // (00시에 근무를 끊어 토/일 가산을 따로 계산하는 대상자 — 달력 카드는 쪼개지 않음)
  const [splitBonusAtMidnight, setSplitBonusAtMidnight] = useState(
    client.splitBonusAtMidnight === true,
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

  // 담당 인력 배정 (admin) — 계정 탭과 양방향. 배정이 없으면 이 대상자의 근무 등록이 불가하다.
  const [assignedIds, setAssignedIds] = useState<Set<string>>(() => new Set(client.assignedStaffIds ?? []));
  const toggleAssigned = (uid: string) =>
    setAssignedIds((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid); else next.add(uid);
      return next;
    });

  // 필드 단위 검증 오류 (키: voucher-복지부, dayActivity, limit-시니어 등)
  const [errors, setErrors] = useState<Record<string, string>>({});

  const parseH = (v: string) => (v.trim() === "" ? undefined : Number(v.trim()));
  const parseAmt = (v: string) => (v.trim() === "" ? undefined : Number(v.trim().replace(/,/g, "")));

  // 이름 변경은 별도 저장 (한도 저장과 분리)
  const handleRename = async () => {
    const trimmed = name.trim();
    if (!trimmed) { toast.error("이름을 입력해주세요."); return; }
    if (trimmed === client.name) { setEditingName(false); return; }
    setSavingName(true);
    try {
      await saveClient({ name: trimmed }, client.id);
      toast.success("이름이 변경됐습니다.");
      setEditingName(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "변경 실패");
    } finally {
      setSavingName(false);
    }
  };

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

    // 서울시 명절 추가 시간 파싱
    const holidayExtraN = parseH(holidayExtraHours);
    if (holidayExtraN !== undefined && (isNaN(holidayExtraN) || holidayExtraN < 0)) {
      errs["holidayExtra"] = "올바른 시간을 입력해주세요.";
    }

    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      toast.error("입력값을 확인해주세요.");
      return;
    }

    setSaving(true);
    try {
      const updates: Partial<Client> = { serviceLimits };
      // 담당자 배정은 admin만 수정 가능 (서버가 staff의 배정 변경을 거부)
      if (isAdminUser) updates.assignedStaffIds = [...assignedIds];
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
      if (holidayExtraN !== undefined && holidayExtraN > 0) {
        updates["활동지원명절추가시간"] = holidayExtraN;
      } else {
        deleteFields.push("활동지원명절추가시간");
      }
      if (splitBonusAtMidnight) {
        updates["splitBonusAtMidnight"] = true;
      } else {
        deleteFields.push("splitBonusAtMidnight");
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
      toast.success("저장됐습니다.");
    } catch (e) {
      const msg = e instanceof Error && e.message ? e.message : "";
      toast.error(msg ? `저장 실패: ${msg}` : "저장 중 오류 발생");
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

  const hasCareCoachLimit = limits["돌봄코치"].trim() !== "";

  return (
    <div className="mt-3 pt-3 border-t border-border space-y-4">
      {/* 이름 — 클릭해야 수정 (admin) */}
      {isAdminUser && (
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-1">이름</p>
          {editingName ? (
            <div className="flex gap-2">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleRename()}
                autoFocus
                className="settings-input flex-1"
              />
              <Button size="sm" onClick={handleRename} disabled={savingName}>{savingName ? "저장 중..." : "저장"}</Button>
              <Button size="sm" variant="secondary" onClick={() => { setName(client.name); setEditingName(false); }}>취소</Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-foreground">{client.name}</span>
              <button type="button" onClick={() => setEditingName(true)} className="text-xs text-primary hover:underline">수정</button>
            </div>
          )}
        </div>
      )}

      {/* 담당자 — admin은 여기서 바로 배정 가능 (계정 탭과 양방향) */}
      {isAdminUser ? (
        <div className="text-xs">
          <p className="font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
            담당자
            <HelpTip label="담당자 도움말" text="담당 지원인력을 지정해야 이 대상자의 근무를 등록할 수 있습니다. 지정하지 않으면 근무 등록 화면에서 인력 목록이 비어 보입니다." />
          </p>
          {(["staff", "worker"] as const).map((role) => {
            const candidates = staffList.filter((u) => u.isActive !== false && hasRole(u, role));
            if (candidates.length === 0) return null;
            return (
              <div key={role} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mb-1.5">
                <span className="text-muted-foreground w-16 shrink-0">{ROLE_LABELS[role]}</span>
                {candidates.map((u) => (
                  <label key={u.uid} className="flex items-center gap-1.5 cursor-pointer select-none min-h-[28px]">
                    <input
                      type="checkbox"
                      checked={assignedIds.has(u.uid!)}
                      onChange={() => toggleAssigned(u.uid!)}
                      className="w-4 h-4 rounded accent-primary"
                    />
                    <span className={assignedIds.has(u.uid!) ? "text-foreground" : "text-muted-foreground"}>{u.name}</span>
                  </label>
                ))}
              </div>
            );
          })}
          {assignedIds.size === 0 && (
            <p className="text-amber-600 mt-1">
              담당 인력이 없으면 이 대상자의 근무를 등록할 수 없습니다. 아래에서 지정 후 저장해주세요.
            </p>
          )}
        </div>
      ) : (
        <div className="text-xs">
          <AssignedStaffView client={client} staffList={staffList} hint="담당자 변경은 관리자에게 요청해주세요." />
        </div>
      )}

      {/* 서비스·한도 */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground flex items-center gap-1">
          서비스·한도
          <InfoTip termKey="한도" />
        </p>
        <p className="text-xs text-muted-foreground">비워두면 해당 서비스는 한도 없이 표시됩니다.</p>

        {/* 활동지원: 바우처별 개별 입력 */}
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: SERVICE_COLORS["활동지원"] }} />
            <span className="text-sm text-gray-700">활동지원</span>
            <InfoTip termKey="바우처" />
            {activityTotalDisplay(voucher) > 0 && (
              <span className="text-xs text-gray-400 ml-auto">총 {activityTotalDisplay(voucher)}h</span>
            )}
          </div>
          <div className="ml-4 space-y-1">
            {(["복지부", "서울시", "지역구"] as const).map((t) => (
              <div key={t}>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-500 w-14 inline-flex items-center gap-1">
                    {t}
                    {t === "복지부" && <HelpTip label="복지부 바우처 도움말" text="복지부 바우처만 남은 시간이 다음 달로 이월됩니다. 서울시·지역구 바우처는 이월되지 않습니다." />}
                  </span>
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
            <div className="text-xs text-gray-600 font-medium mb-1 flex items-center gap-1">
              복지부 이월 설정
              <HelpTip label="이월 설정 도움말" text="이월: 지난달에 쓰지 않고 남은 복지부 시간을 다음 달 한도에 더하는 것입니다. 시스템 사용을 시작하는 달(시작월)과 그 시점에 이미 남아 있던 시간(시작값)을 입력하면 이후는 자동 계산됩니다." />
            </div>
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

          {/* 서울시 명절 추가 시간 */}
          <div className="ml-4 mt-2 pt-2 border-t border-gray-200 space-y-1">
            <div className="text-xs text-gray-600 font-medium mb-1 flex items-center gap-1">
              서울시 명절 추가 시간
              <HelpTip label="명절 추가 도움말" text="서울시 바우처 이용자에게만 입력합니다. 명절(설날·추석)이 있는 달의 활동지원 한도에 이 시간을 더합니다. 다음 달로 이월되지 않고 그 달에 사용해야 합니다. 서울시 바우처가 아니면 비워두세요." />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500 w-14">추가 시간</span>
              <input
                type="number" min="0" step="0.5"
                value={holidayExtraHours}
                onChange={(e) => setHolidayExtraHours(e.target.value)}
                placeholder="—"
                aria-invalid={errors["holidayExtra"] ? "true" : undefined}
                className={`border rounded px-2 py-1 text-xs flex-1 text-right ${errors["holidayExtra"] ? "border-destructive" : ""}`}
              />
              <span className="text-xs text-gray-400">h</span>
            </div>
            {errors["holidayExtra"] && <p className="form-error ml-16">{errors["holidayExtra"]}</p>}
          </div>
          <div className="ml-4 mt-1.5">
            <label className="flex items-start gap-1.5 text-xs text-gray-600 cursor-pointer">
              <input
                type="checkbox"
                checked={splitBonusAtMidnight}
                onChange={(e) => setSplitBonusAtMidnight(e.target.checked)}
                className="w-3.5 h-3.5 rounded mt-0.5 shrink-0"
              />
              <span>
                자정 기준 가산 분할
                <HelpTip
                  label="자정 분할 도움말"
                  text="이 대상자의 활동지원·자부담 야간가산 일 4시간 한도를 자정(00시) 기준으로 날짜별로 나눠 계산합니다. 예: 토 10:00~일 07:00 근무는 토요일 야간 1시간 + 일요일 3.5시간으로 각 날짜에 4시간까지 따로 인정됩니다(합산 시작일 4시간 캡 대신). 달력 카드는 쪼개지 않고 계산만 나눕니다. 켠 뒤 기존 근무에 반영하려면 해당 근무를 다시 저장하거나 migrate:midnight-split을 실행하세요."
                />
              </span>
            </label>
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
            <InfoTip termKey="확장형" />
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
              <span className="text-xs text-gray-500 w-14 flex items-center gap-1">등급<InfoTip termKey="등급" /></span>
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
                <span className="text-xs text-gray-500 flex items-center gap-1">연간 풀:<InfoTip termKey="연간풀" /></span>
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
      </div>

      {/* 저장 / 닫기 */}
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={handleSave} disabled={saving}>{saving ? "저장 중..." : "저장"}</Button>
        <Button size="sm" variant="secondary" onClick={onClose}>닫기</Button>
      </div>

      {/* 삭제 (admin) */}
      {isAdminUser && (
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
      )}
    </div>
  );
}
