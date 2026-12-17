// src/features/settings/components/client/ClientInlineEditor.tsx
// ClientList에서 분리한 대상자 편집 폼 — 이름·팀·담당자·서비스·이용 시간대를 요약 줄로 세우고 고칠 줄만 펼친다(`ClientEditorSections`).
// 입력 상태는 useClientEditorForm 하나이고, 초기값·저장 규칙은 domain/client/clientEditorForm이 그대로 정한다.
// 자정 분할을 바꾸면 저장 뒤 이미 저장된 근무를 다시 계산하는 알림(관리자 — `ClientSplitRecalcNotice`, 설계 E32)이나
// 관리자에게 부탁하라는 안내(사회복지사)를 띄운다.
"use client";
import { useState } from "react";
import { saveClient, hardDeleteClient } from "@/services/client.service";
import { type StaffListEntry } from "./clientParts";
import { ClientDeactivateDialog } from "./ClientDeactivateDialog";
import { ClientDeleteSection } from "./ClientDeleteSection";
import { ClientSplitRecalcNotice, SPLIT_CHANGED_STAFF_NOTICE } from "./ClientSplitRecalcNotice";
import { Button } from "@/components/ui/Button";
import toast from "react-hot-toast";
import type { Client } from "@/types";
import { ClientEditorSections, useOpenSections } from "@/features/settings/components/client/ClientEditorSections";
import { ASSIGNEE_SECTION, changedSections, sectionsWithErrors } from "@/features/settings/components/client/editorSectionSummary";
import { useClientEditorForm } from "@/features/settings/components/client/useClientEditorForm";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";

// 펼친 행에서 바로 편집 — 팀·담당자·한도·바우처·이월·가용성은 아래 '저장' 한 번에 보내고,
// 이름(admin)은 따로 저장한다(`ClientNameField`). 비활성화·완전 삭제는 맨 아래 글 단추로 연다.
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
  const [showDelete, setShowDelete] = useState(false);
  const [confirmingDeactivate, setConfirmingDeactivate] = useState(false);
  const [splitChanged, setSplitChanged] = useState(false);

  // 팀·담당자·한도·바우처·이월·가용성 입력은 폼 하나(useClientEditorForm)가 든다.
  const editor = useClientEditorForm(client);
  const { form, markSaved } = editor;
  const sections = useOpenSections(() => (isAdminUser && form.assigneeIds.length === 0 ? [ASSIGNEE_SECTION] : []));
  const changed = changedSections(form, editor.savedFields);

  const handleSave = async () => {
    // 폼 → 저장 요청(변경/삭제) 규칙은 domain/client/clientEditorForm이 결정한다(테스트 있음).
    const { request, errors } = editor.buildUpdate(isAdminUser);
    if (!request) {
      sections.openMany(sectionsWithErrors(errors));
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
    <div className="mt-3 space-y-3 border-t border-border pt-2">
      <ClientEditorSections client={client} isAdminUser={isAdminUser} staffList={staffList} teams={teams} editor={editor} sections={sections} />

      <EditorSaveBar saving={saving} changed={changed} onSave={handleSave} onClose={onClose} />

      {splitChanged && (
        <ClientSplitRecalcNotice clientId={client.id} clientName={client.name} onClose={() => setSplitChanged(false)} />
      )}

      {isAdminUser && (
        <button type="button" aria-expanded={showDelete} onClick={() => setShowDelete((v) => !v)} className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
          이 대상자를 비활성화하거나 삭제하려면
        </button>
      )}
      {isAdminUser && showDelete && (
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
 * 스크롤 상자가 되어 붙지 않는다. 고친 줄을 접어도 저장 전이면 여기서 '고친 곳'으로 알린다.
 */
function EditorSaveBar({ saving, changed, onSave, onClose }: { saving: boolean; changed: string[]; onSave: () => void; onClose: () => void }) {
  return (
    <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-2 flex flex-wrap items-center gap-2 border-t border-border bg-card px-2 py-3 shadow-[0_-8px_12px_-10px_rgb(0_0_0/0.25)] md:bottom-0">
      <Button size="sm" onClick={onSave} disabled={saving}>{saving ? "저장 중..." : "저장"}</Button>
      <Button size="sm" variant="secondary" onClick={onClose}>닫기</Button>
      {changed.length > 0 && !saving && <span className="text-xs text-warning">고친 곳: {changed.join(" · ")} — 저장하세요</span>}
    </div>
  );
}
