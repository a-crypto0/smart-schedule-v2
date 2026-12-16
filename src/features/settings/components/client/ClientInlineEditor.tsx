// src/features/settings/components/client/ClientInlineEditor.tsx
// ClientList에서 분리한 대상자 편집 폼(이름·담당자·한도·바우처·이월).
// 입력 상태는 useClientEditorForm 하나이고, 초기값·저장 규칙은 domain/client/clientEditorForm이 그대로 정한다 —
// 담당자만 고르는 방법이 바뀌어(검색·선택 칩) AssigneePicker로 나가 있다. 자정 분할을 바꾸면 저장 뒤 이미 저장된 근무를
// 다시 계산하는 알림(관리자 — `ClientSplitRecalcNotice`, 설계 E32)이나 관리자에게 부탁하라는 안내(사회복지사)를 띄운다.
"use client";
import { useMemo, useState } from "react";
import { saveClient, hardDeleteClient } from "@/services/client.service";
import { ClientNameField } from "./ClientNameField";
import { AssigneeView, type StaffListEntry } from "./clientParts";
import { AssigneePicker } from "./AssigneePicker";
import { ClientDeactivateDialog } from "./ClientDeactivateDialog";
import { ClientDeleteSection } from "./ClientDeleteSection";
import { ClientSplitRecalcNotice, SPLIT_CHANGED_STAFF_NOTICE } from "./ClientSplitRecalcNotice";
import { Button } from "@/components/ui/Button";
import { InfoTip } from "@/components/ui/InfoTip";
import toast from "react-hot-toast";
import type { Client } from "@/types";
import { ClientLimitsEditor } from "@/features/settings/components/client/ClientLimitsEditor";
import { ClientAvailabilityEditor } from "@/features/settings/components/client/ClientAvailabilityEditor";
import { useClientEditorForm } from "@/features/settings/components/client/useClientEditorForm";
import { DEFAULT_TEAMS } from "@/domain/team/teamConfig";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";

// 펼친 행에서 바로 편집 — 담당자·팀·한도·바우처·이월·가용성은 아래 '저장' 한 번에 보내고,
// 이름(admin)은 따로 저장한다(`ClientNameField`). 비활성화·완전 삭제도 여기서 한다.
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
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDeactivate, setConfirmingDeactivate] = useState(false);
  const [splitChanged, setSplitChanged] = useState(false);

  // 담당자·팀·한도·바우처·이월·가용성 입력은 폼 하나(useClientEditorForm)가 든다.
  const { form, setField, toggleAssigned, errors, buildUpdate, welfareChanged, dirty, markSaved } = useClientEditorForm(client);
  const assignedIds = useMemo(() => new Set(form.assigneeIds), [form.assigneeIds]);
  // 팀 (admin) — 설정된 팀 목록에서 선택. 목록이 없으면 기본 팀, 기존 값이 목록 밖이면 함께 노출.
  const teamOptions = Array.from(
    new Set([...(teams.length ? teams : [...DEFAULT_TEAMS]), ...(form.team ? [form.team] : [])]),
  );

  const handleSave = async () => {
    // 폼 → 저장 요청(변경/삭제) 규칙은 domain/client/clientEditorForm이 결정한다(테스트 있음).
    const request = buildUpdate(isAdminUser);
    if (!request) {
      toast.error("입력값을 확인해주세요.");
      return;
    }
    const { updates, deleteFields } = request;
    const sent = form;
    const splitToggled = form.splitBonusAtMidnight !== (client.splitBonusAtMidnight === true);

    setSaving(true);
    try {
      await saveClient(updates, client.id, { deleteFields });
      markSaved(sent);
      toast.success("저장됐습니다.");
      if (splitToggled && isAdminUser) setSplitChanged(true);
      else if (splitToggled) toast(SPLIT_CHANGED_STAFF_NOTICE, { duration: 10000 });
    } catch (e) {
      toast.error(apiErrorText(e, "저장하지 못했습니다."));
    } finally {
      setSaving(false);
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
      toast.error(apiErrorText(e, "삭제하지 못했습니다.", {
        "client-has-records": "근무·할일·패턴 이력이 있어 완전 삭제할 수 없습니다. 대신 비활성화하세요.",
      }));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mt-3 pt-3 border-t border-border space-y-5">
      {/* 이름(따로 저장)·팀 — 한 줄 (admin) */}
      {isAdminUser && (
        <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
          <ClientNameField client={client} />
          <div>
            <label htmlFor={`client-team-${client.id}`} className="mb-1 flex h-6 items-center text-xs text-muted-foreground">팀</label>
            <select id={`client-team-${client.id}`} value={form.team} onChange={(e) => setField("team", e.target.value)} className="settings-select min-w-[10rem]">
              <option value="">(미지정)</option>
              {teamOptions.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* 담당자 — admin은 여기서 바로 배정 가능 (지원인력·계정 화면과 양방향) */}
      {isAdminUser ? (
        <div className="text-xs">
          <p className="mb-1.5 flex items-center gap-1 text-sm font-semibold text-foreground">
            담당자
            <InfoTip label="담당자 도움말" text="담당 지원인력을 지정해야 이 대상자의 근무를 등록할 수 있습니다. 지정하지 않으면 근무 등록 화면에서 인력 목록이 비어 보입니다. 이름 일부나 초성(예: ㄱㄱㅅ)으로 검색해 고를 수 있고, 한 명만 남으면 Enter로 바로 지정됩니다." />
          </p>
          <AssigneePicker staffList={staffList} assignedIds={assignedIds} onToggle={toggleAssigned} />
          {assignedIds.size === 0 && (
            <p className="text-amber-600 mt-1">
              담당 인력이 없으면 이 대상자의 근무를 등록할 수 없습니다. 위에서 지정 후 저장해주세요.
            </p>
          )}
        </div>
      ) : (
        <div className="text-xs">
          <AssigneeView client={client} staffList={staffList} hint="담당자 변경은 관리자에게 요청해주세요." />
        </div>
      )}

      <ClientLimitsEditor form={form} setField={setField} errors={errors} welfareChanged={welfareChanged} />

      <ClientAvailabilityEditor
        availableWindows={form.availableWindows}
        setAvailableWindows={(next) => setField("availableWindows", next)}
        defaultSessionHours={form.defaultSessionHours}
        setDefaultSessionHours={(next) => setField("defaultSessionHours", next)}
        errors={errors}
      />

      <EditorSaveBar saving={saving} dirty={dirty} onSave={handleSave} onClose={onClose} />

      {splitChanged && (
        <ClientSplitRecalcNotice clientId={client.id} clientName={client.name} onClose={() => setSplitChanged(false)} />
      )}

      {isAdminUser && (
        <ClientDeleteSection deleting={deleting} onDeactivate={() => setConfirmingDeactivate(true)} onHardDelete={handleHardDelete} />
      )}
      {confirmingDeactivate && (
        <ClientDeactivateDialog
          client={client}
          onClose={() => setConfirmingDeactivate(false)}
          onDeactivated={() => { setConfirmingDeactivate(false); onClose(); }}
        />
      )}
    </div>
  );
}

/**
 * 저장·닫기 — 편집 칸이 길어 화면 아래에 붙여 둔다(사용자 요청 2026-12-16). 편집기 끝에 닿으면 제자리에 멈춘다.
 * 휴대폰은 하단 탭(h-16) 위에 붙인다. 목록(`ClientList`)의 ul은 overflow-clip이어야 한다 — overflow-hidden이면 그 ul이
 * 스크롤 상자가 되어 붙지 않는다.
 */
function EditorSaveBar({ saving, dirty, onSave, onClose }: { saving: boolean; dirty: boolean; onSave: () => void; onClose: () => void }) {
  return (
    <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-2 flex flex-wrap items-center gap-2 border-t border-border bg-card px-2 py-3 shadow-[0_-8px_12px_-10px_rgb(0_0_0/0.25)] md:bottom-0">
      <Button size="sm" onClick={onSave} disabled={saving}>{saving ? "저장 중..." : "저장"}</Button>
      <Button size="sm" variant="secondary" onClick={onClose}>닫기</Button>
      {dirty && !saving && <span className="text-xs text-warning">저장하지 않은 변경이 있습니다</span>}
    </div>
  );
}
