// src/features/dashboard/components/EditWorkerProfileModal.tsx
"use client";
import { useState } from "react";
import { updateAccount, resetAccountPassword } from "@/services/account.service";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { ChipListInput } from "@/components/ui/ChipListInput";
import toast from "react-hot-toast";
import type { Worker } from "@/types";
import { apiErrorText, type ApiErrorOverrides } from "@/domain/shared/apiErrorCodes";

/**
 * 이 창의 거부는 대상자가 아니라 지원인력 기준이다 — 서버는 그 지원인력과 **활성** 담당 대상자를 함께 맡을 때만 소속·메모 수정과
 * 비밀번호 재설정을 받는다(`staffLinkedToWorker` — 설계 D3-05). 창을 연 뒤 담당이 풀리거나 대상자를 지우면 `unassigned-client`다.
 */
const WORKER_ACCOUNT_ERRORS: ApiErrorOverrides = {
  "unassigned-client": "지금 함께 맡은 대상자가 없는 지원인력입니다. 화면을 새로고침해 주세요.",
};

/**
 * 홈 "담당 지원인력" 카드에서 여는 편집 모달 — 소속(제공기관)·메모만.
 * 이름·역할·담당 대상자는 관리자 전용이라 여기서 편집하지 않는다(서버도 사회복지사에겐 소속·메모만 허용).
 */
export function EditWorkerProfileModal({
  worker,
  orgSuggestions = [],
  onClose,
}: {
  worker: Worker;
  orgSuggestions?: string[];
  onClose: () => void;
}) {
  const [organizations, setOrganizations] = useState<string[]>(worker.organizations ?? []);
  const [memo, setMemo] = useState(worker.memo ?? "");
  const [saving, setSaving] = useState(false);
  const [deletingMemo, setDeletingMemo] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [tempPassword, setTempPassword] = useState<string | null>(null);

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateAccount(worker.id, { organizations, memo: memo.trim() });
      toast.success("저장됐습니다.");
      onClose();
    } catch (err) {
      toast.error(apiErrorText(err, "저장하지 못했습니다.", WORKER_ACCOUNT_ERRORS));
    } finally {
      setSaving(false);
    }
  };

  /**
   * 메모만 지운다 — 소속 입력은 건드리지 않으려고 `memo`만 보낸다(서버는 부분 갱신을 받는다).
   * 저장 버튼으로 빈 메모를 저장하는 것과 결과는 같지만, 지우는 길이 화면에 보이도록 따로 뒀다.
   */
  const handleDeleteMemo = async () => {
    if (!confirm(`${worker.name}님의 메모를 삭제하시겠습니까?`)) return;
    setDeletingMemo(true);
    try {
      await updateAccount(worker.id, { memo: "" });
      setMemo("");
      toast.success("메모를 삭제했습니다.");
    } catch (err) {
      toast.error(apiErrorText(err, "메모를 지우지 못했습니다.", WORKER_ACCOUNT_ERRORS));
    } finally {
      setDeletingMemo(false);
    }
  };

  const handleResetPassword = async () => {
    if (!confirm(`${worker.name}님의 비밀번호를 재설정하시겠습니까?\n임시 비밀번호가 생성되며, 본인이 다시 로그인하면 변경을 요청받습니다.`)) return;
    setResetting(true);
    try {
      const pw = await resetAccountPassword(worker.id);
      setTempPassword(pw);
      toast.success("임시 비밀번호가 생성됐습니다.");
    } catch (err) {
      toast.error(apiErrorText(err, "비밀번호를 재설정하지 못했습니다.", WORKER_ACCOUNT_ERRORS));
    } finally {
      setResetting(false);
    }
  };

  const copyPassword = async () => {
    if (!tempPassword) return;
    await navigator.clipboard.writeText(tempPassword);
    toast.success("비밀번호를 복사했습니다.");
  };

  return (
    <Modal isOpen onClose={onClose} title={`${worker.name} — 소속·메모`}>
      <div className="space-y-4">
        <p className="text-xs text-muted-foreground">이름·역할·담당 대상자는 관리자만 변경할 수 있습니다.</p>

        <ChipListInput
          label="소속(제공기관)"
          values={organizations}
          onChange={setOrganizations}
          suggestions={orgSuggestions}
          placeholder="기관명 입력 후 Enter (여러 개 가능)"
          inputLabel="소속 기관 추가"
          inputClassName="form-input"
        />

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="worker-profile-memo">메모</label>
            {(worker.memo ?? "") !== "" && (
              <button
                type="button"
                onClick={handleDeleteMemo}
                disabled={deletingMemo || saving}
                className="text-xs font-medium text-destructive/80 hover:text-destructive disabled:opacity-50"
              >
                {deletingMemo ? "삭제 중..." : "🗑 메모 삭제"}
              </button>
            )}
          </div>
          <textarea
            id="worker-profile-memo"
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            rows={3}
            placeholder="예: 수요일은 17시까지만 근무 가능 / 매월 첫째주 목요일 근무 불가"
            className="form-input w-full resize-y"
          />
          <p className="mt-1 text-[11px] text-muted-foreground">
            내용을 비우고 저장해도 지워집니다.
          </p>
        </div>

        {/* 비밀번호 재설정 — 담당 지원인력 한정(서버에서 재검증) */}
        <div className="pt-3 border-t border-border">
          {tempPassword ? (
            <div className="rounded-lg bg-muted p-3">
              <p className="text-xs text-muted-foreground mb-1.5">임시 비밀번호 — 지원인력에게 전달하세요(다음 로그인 시 변경 요청됨).</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 break-all rounded border border-border bg-card px-2 py-1 text-sm font-mono">{tempPassword}</code>
                <Button type="button" size="sm" variant="secondary" onClick={copyPassword}>복사</Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleResetPassword}
              disabled={resetting}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 disabled:opacity-50"
            >
              🔑 {resetting ? "재설정 중..." : "비밀번호 재설정"}
            </button>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
          <Button size="sm" variant="secondary" onClick={onClose} disabled={saving}>취소</Button>
          <Button size="sm" onClick={handleSave} disabled={saving}>{saving ? "저장 중..." : "저장"}</Button>
        </div>
      </div>
    </Modal>
  );
}
