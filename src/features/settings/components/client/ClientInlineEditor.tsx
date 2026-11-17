// src/features/settings/components/client/ClientInlineEditor.tsx
// ClientList에서 분리한 대상자 편집 폼(이름·담당자·한도·바우처·이월).
// 입력 상태는 useClientEditorForm 하나이고, 초기값·저장 규칙은 domain/client/clientEditorForm이 그대로 정한다 —
// 담당자만 고르는 방법이 바뀌어(검색·선택 칩) AssignedStaffPicker로 나가 있다.
"use client";
import { useMemo, useState } from "react";
import { saveClient, deleteClient, hardDeleteClient } from "@/services/client.service";
import { AssignedStaffView, type StaffListEntry } from "./clientParts";
import { AssignedStaffPicker } from "./AssignedStaffPicker";
import { Button } from "@/components/ui/Button";
import { InfoTip } from "@/components/ui/InfoTip";
import toast from "react-hot-toast";
import type { Client } from "@/types";
import { ClientLimitsEditor } from "@/features/settings/components/client/ClientLimitsEditor";
import { ClientAvailabilityEditor } from "@/features/settings/components/client/ClientAvailabilityEditor";
import { useClientEditorForm } from "@/features/settings/components/client/useClientEditorForm";
import { DEFAULT_TEAMS } from "@/domain/team/teamConfig";

// 펼친 행에서 바로 편집 — 담당자·팀·한도·바우처·이월·가용성은 아래 '저장' 한 번에 보내고,
// 이름(admin)은 따로 저장한다. 비활성화·완전 삭제도 여기서 한다.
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

  // 담당자·팀·한도·바우처·이월·가용성 입력은 폼 하나(useClientEditorForm)가 든다.
  const { form, setField, toggleAssigned, errors, buildUpdate } = useClientEditorForm(client);
  const assignedIds = useMemo(() => new Set(form.assignedStaffIds), [form.assignedStaffIds]);
  // 팀 (admin) — 설정된 팀 목록에서 선택. 목록이 없으면 기본 팀, 기존 값이 목록 밖이면 함께 노출.
  const teamOptions = Array.from(
    new Set([...(teams.length ? teams : [...DEFAULT_TEAMS]), ...(form.team ? [form.team] : [])]),
  );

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
    const request = buildUpdate(isAdminUser);
    if (!request) {
      toast.error("입력값을 확인해주세요.");
      return;
    }
    const { updates, deleteFields } = request;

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

      {/* 담당자 — admin은 여기서 바로 배정 가능 (지원인력·계정 화면과 양방향) */}
      {isAdminUser ? (
        <div className="text-xs">
          <p className="mb-1.5 flex items-center gap-1 font-medium text-muted-foreground">
            담당자
            <InfoTip label="담당자 도움말" text="담당 지원인력을 지정해야 이 대상자의 근무를 등록할 수 있습니다. 지정하지 않으면 근무 등록 화면에서 인력 목록이 비어 보입니다. 이름 일부나 초성(예: ㄱㄱㅅ)으로 검색해 고를 수 있고, 한 명만 남으면 Enter로 바로 지정됩니다." />
          </p>
          <AssignedStaffPicker staffList={staffList} assignedIds={assignedIds} onToggle={toggleAssigned} />
          {assignedIds.size === 0 && (
            <p className="text-amber-600 mt-1">
              담당 인력이 없으면 이 대상자의 근무를 등록할 수 없습니다. 위에서 지정 후 저장해주세요.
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
          <select value={form.team} onChange={(e) => setField("team", e.target.value)} className="settings-input">
            <option value="">(미지정)</option>
            {teamOptions.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
      )}

      <ClientLimitsEditor form={form} setField={setField} errors={errors} />

      <ClientAvailabilityEditor
        availableWindows={form.availableWindows}
        setAvailableWindows={(next) => setField("availableWindows", next)}
        defaultSessionHours={form.defaultSessionHours}
        setDefaultSessionHours={(next) => setField("defaultSessionHours", next)}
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
