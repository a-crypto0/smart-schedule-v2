// src/components/settings/account/EditAccountModal.tsx
// AccountList에서 분리한 계정 수정 모달(이름·역할 편집). 동작 불변.
"use client";
import { useEffect, useRef, useState } from "react";
import { updateAccount, saveClientsBatch } from "@/services/settings.service";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { getUserRoles, hasAnyRole } from "@/domain/access/roles";
import { ROLE_LABELS } from "@/constants";
import { ROLES, UPDATE_ERROR_LABELS } from "./accountParts";
import toast from "react-hot-toast";
import type { AppUser, Client, UserRole } from "@/types";

export function EditAccountModal({
  account,
  clients,
  onClose,
  onResetPassword,
}: {
  account: AppUser;
  clients: Client[];
  onClose: () => void;
  onResetPassword: () => void;
}) {
  const [name, setName] = useState(account.name);
  const [roles, setRoles] = useState<UserRole[]>(getUserRoles(account));
  const [saving, setSaving] = useState(false);

  // 담당 대상자 — 사회복지사/지원인력 계정만 (이 계정이 담당할 대상자를 선택)
  const canAssignClients = hasAnyRole(account, ["staff", "worker"]);
  const [assignedClientIds, setAssignedClientIds] = useState<Set<string>>(new Set());
  const [clientQuery, setClientQuery] = useState("");
  const initedRef = useRef(false);

  // 대상자 목록이 준비되면 현재 배정으로 1회 초기화 (구독 지연 대비)
  useEffect(() => {
    if (initedRef.current || clients.length === 0) return;
    setAssignedClientIds(new Set(clients.filter((c) => c.assignedStaffIds?.includes(account.uid)).map((c) => c.id)));
    initedRef.current = true;
  }, [clients, account.uid]);

  const toggleRole = (r: UserRole) =>
    setRoles((prev) => (prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r]));

  const toggleClient = (id: string) =>
    setAssignedClientIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const normalizedClientQuery = clientQuery.trim().toLowerCase();
  const visibleClients = clients.filter(
    (c) => !normalizedClientQuery || c.name.toLowerCase().includes(normalizedClientQuery),
  );

  const handleSave = async () => {
    if (!name.trim()) { toast.error("이름을 입력해주세요."); return; }
    if (roles.length === 0) { toast.error("역할을 1개 이상 선택해주세요."); return; }
    setSaving(true);
    try {
      await updateAccount(account.uid, { name: name.trim(), roles });

      // 담당 대상자 배정 반영 — 변경된 대상자만, 이 uid만 토글(다른 담당자는 보존)
      if (canAssignClients) {
        const batch: { id: string; data: Partial<Client> }[] = [];
        for (const c of clients) {
          const has = c.assignedStaffIds?.includes(account.uid) ?? false;
          const should = assignedClientIds.has(c.id);
          if (has === should) continue;
          const base = c.assignedStaffIds ?? [];
          const next = should ? [...base, account.uid] : base.filter((uid) => uid !== account.uid);
          batch.push({ id: c.id, data: { assignedStaffIds: next } });
        }
        if (batch.length > 0) await saveClientsBatch(batch);
      }

      toast.success("계정이 수정됐습니다.");
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "수정 실패";
      toast.error(UPDATE_ERROR_LABELS[msg] ?? msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={`${account.loginId} — 계정 수정`}>
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">이름</label>
          <input value={name} onChange={(e) => setName(e.target.value)} className="settings-input w-full" />
        </div>
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-1.5">역할 (여러 개 선택 가능 — 겸직 지원)</p>
          <div className="flex flex-wrap gap-2">
            {ROLES.map((r) => {
              const checked = roles.includes(r);
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => toggleRole(r)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    checked
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-muted-foreground border-border hover:border-primary/50"
                  }`}
                >
                  {ROLE_LABELS[r]}
                </button>
              );
            })}
          </div>
        </div>

        {/* 담당 대상자 (사회복지사/지원인력 계정만) */}
        {canAssignClients && (
          <div>
            <p className="text-xs font-medium text-muted-foreground mb-1.5">
              담당 대상자 ({assignedClientIds.size}명)
            </p>
            {clients.length === 0 ? (
              <p className="text-xs text-muted-foreground">등록된 대상자가 없습니다.</p>
            ) : (
              <>
                <div className="relative mb-2">
                  <svg
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"
                    fill="none" stroke="currentColor" viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
                  </svg>
                  <input
                    value={clientQuery}
                    onChange={(e) => setClientQuery(e.target.value)}
                    placeholder="대상자 검색"
                    aria-label="대상자 검색"
                    className="settings-input w-full pl-8"
                  />
                </div>
                <div className="max-h-48 overflow-y-auto rounded-lg border border-border divide-y divide-border">
                  {visibleClients.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-muted/50">
                      <input
                        type="checkbox"
                        checked={assignedClientIds.has(c.id)}
                        onChange={() => toggleClient(c.id)}
                        className="w-4 h-4 rounded accent-primary"
                      />
                      <span className="text-sm text-foreground">{c.name}</span>
                    </label>
                  ))}
                  {visibleClients.length === 0 && (
                    <p className="px-3 py-3 text-xs text-muted-foreground text-center">검색 결과가 없습니다.</p>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        <div className="flex items-center justify-between pt-3 border-t border-border">
          <button
            type="button"
            onClick={onResetPassword}
            className="text-xs text-blue-600 hover:text-blue-700 font-medium"
          >
            🔑 비밀번호 재설정
          </button>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={onClose} disabled={saving}>취소</Button>
            <Button size="sm" onClick={handleSave} disabled={saving}>{saving ? "저장 중..." : "저장"}</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
