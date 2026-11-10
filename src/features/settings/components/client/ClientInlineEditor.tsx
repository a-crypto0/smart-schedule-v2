// src/features/settings/components/client/ClientInlineEditor.tsx
// ClientList에서 분리한 대상자 편집 폼(이름·담당자·한도·바우처·이월).
// 저장 규칙은 domain/client/clientEditorForm이 그대로 정한다 — 담당자만 고르는 방법이
// 바뀌어(검색·선택 칩) AssignedStaffPicker로 나가 있다.
"use client";
import { useState } from "react";
import { buildClientEditorUpdate } from "@/domain/client/clientEditorForm";
import { saveClient, deleteClient, hardDeleteClient } from "@/services/settings.service";
import { AssignedStaffView, type StaffListEntry } from "./clientParts";
import { AssignedStaffPicker } from "./AssignedStaffPicker";
import { Button } from "@/components/ui/Button";
import { HelpTip } from "@/components/ui/HelpTip";
import toast from "react-hot-toast";
import type { Client } from "@/types";
import { ClientLimitsEditor } from "@/features/settings/components/client/ClientLimitsEditor";
import { ClientAvailabilityEditor } from "@/features/settings/components/client/ClientAvailabilityEditor";
import { LTC_SERVICES, OTHER_SERVICES } from "@/domain/client/clientLimitFields";
import { DEFAULT_TEAMS } from "@/domain/team/teamConfig";

// 펼친 행에서 바로 편집 — 이름·담당자·한도(+삭제)를 한 폼에서 처리하고 한 번에 저장한다.
// 기존 ServiceLimitModal/AssignedStaffModal/ClientEditModal의 폼·검증·저장 로직을 통합했다.
export function ClientInlineEditor({
  client,
  isAdminUser,
  staffList,
  teams,
  onClose,
}: {
  client: Client;
  isAdminUser: boolean;
  staffList: StaffListEntry[];
  teams: string[];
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
  const [carryoverStartYear, setCarryoverStartYear] = useState<string>(
    client.활동지원CarryoverStartYear !== undefined ? String(client.활동지원CarryoverStartYear) : "",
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

  // 주간활동 확장형: 체크하면 그 해 정해진 시간을 활동지원 복지부에서 뺀다 — 입력한 이용 시간과 무관(A2-002)
  const [dayActivityExtended, setDayActivityExtended] = useState(
    client.주간활동ExtendedHours !== undefined
  );
  const [dayActivityExtendedHours, setDayActivityExtendedHours] = useState(
    client.주간활동ExtendedHours !== undefined ? String(client.주간활동ExtendedHours) : ""
  );

  // 장기요양: 등급 + 월 급여 한도 + 서비스별 시간 한도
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

  // 팀 (admin) — 설정된 팀 목록에서 선택. 목록이 없으면 기본 팀, 기존 값이 목록 밖이면 함께 노출.
  const [availableWindows, setAvailableWindows] = useState(client.availableWindows);
  const [defaultSessionHours, setDefaultSessionHours] = useState<string>(
    client.defaultSessionHours !== undefined ? String(client.defaultSessionHours) : "",
  );
  const [team, setTeam] = useState<string>(client.team ?? "");
  const teamOptions = Array.from(
    new Set([...(teams.length ? teams : [...DEFAULT_TEAMS]), ...(team ? [team] : [])]),
  );

  // 필드 단위 검증 오류 (키: voucher-복지부, dayActivity, limit-시니어 등)
  const [errors, setErrors] = useState<Record<string, string>>({});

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
    // 폼 → 저장 요청(변경/삭제) 규칙은 domain/client/clientEditorForm이 결정한다(테스트 있음).
    const { errors: errs, updates, deleteFields } = buildClientEditorUpdate({
      voucher, carryoverStartMonth, carryoverStartYear, initialCarryover, holidayExtraHours, splitBonusAtMidnight,
      dayActivityLimit, dayActivityExtended, dayActivityExtendedHours,
      ltcGrade, ltcAmount, ltcLimits, limits, careCoachAnnual,
      availableWindows, defaultSessionHours,
      team, assignedStaffIds: [...assignedIds], isAdmin: isAdminUser,
    }, client);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      toast.error("입력값을 확인해주세요.");
      return;
    }

    setSaving(true);
    try {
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
          <p className="mb-1.5 flex items-center gap-1 font-medium text-muted-foreground">
            담당자
            <HelpTip label="담당자 도움말" text="담당 지원인력을 지정해야 이 대상자의 근무를 등록할 수 있습니다. 지정하지 않으면 근무 등록 화면에서 인력 목록이 비어 보입니다. 이름 일부나 초성(예: ㄱㄱㅅ)으로 검색해 고를 수 있고, 한 명만 남으면 Enter로 바로 지정됩니다." />
          </p>
          <AssignedStaffPicker staffList={staffList} assignedIds={assignedIds} onToggle={toggleAssigned} />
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

      {/* 팀 (admin 전용) */}
      {isAdminUser && (
        <div className="text-xs">
          <p className="font-medium text-muted-foreground mb-1.5">팀</p>
          <select value={team} onChange={(e) => setTeam(e.target.value)} className="settings-input">
            <option value="">(미지정)</option>
            {teamOptions.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
      )}

      <ClientLimitsEditor
        voucher={voucher}
        setVoucher={setVoucher}
        carryoverStartMonth={carryoverStartMonth}
        setCarryoverStartMonth={setCarryoverStartMonth}
        carryoverStartYear={carryoverStartYear}
        setCarryoverStartYear={setCarryoverStartYear}
        initialCarryover={initialCarryover}
        setInitialCarryover={setInitialCarryover}
        holidayExtraHours={holidayExtraHours}
        setHolidayExtraHours={setHolidayExtraHours}
        splitBonusAtMidnight={splitBonusAtMidnight}
        setSplitBonusAtMidnight={setSplitBonusAtMidnight}
        dayActivityLimit={dayActivityLimit}
        setDayActivityLimit={setDayActivityLimit}
        dayActivityExtended={dayActivityExtended}
        setDayActivityExtended={setDayActivityExtended}
        dayActivityExtendedHours={dayActivityExtendedHours}
        setDayActivityExtendedHours={setDayActivityExtendedHours}
        ltcGrade={ltcGrade}
        setLtcGrade={setLtcGrade}
        ltcAmount={ltcAmount}
        setLtcAmount={setLtcAmount}
        ltcLimits={ltcLimits}
        setLtcLimits={setLtcLimits}
        limits={limits}
        setLimits={setLimits}
        careCoachAnnual={careCoachAnnual}
        setCareCoachAnnual={setCareCoachAnnual}
        errors={errors}
      />

      <ClientAvailabilityEditor
        availableWindows={availableWindows}
        setAvailableWindows={setAvailableWindows}
        defaultSessionHours={defaultSessionHours}
        setDefaultSessionHours={setDefaultSessionHours}
        errors={errors}
      />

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
