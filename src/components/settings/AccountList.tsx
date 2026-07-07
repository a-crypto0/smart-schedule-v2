"use client";
import { useEffect, useRef, useState } from "react";
import { subscribeAllUsers, subscribeClients, saveClientsBatch, createAccount, updateAccount, toggleUserActive, resetAccountPassword, resolveSignupRequest } from "@/services/settings.service";
import { ROLE_LABELS, formatRoleLabels } from "@/constants";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { SettingsPanelHeader } from "@/components/settings/SettingsPanelHeader";
import { getUserRoles, hasAnyRole } from "@/utils/roles";
import { parseAccountsFromCSV, generateAccountTemplate, type ParsedAccount, type ParseError } from "@/utils/csv-parser";
import toast from "react-hot-toast";
import type { AppUser, Client, UserRole } from "@/types";

const ROLES: UserRole[] = ["admin", "staff", "coach", "worker"];

const ROLE_BADGES: Record<UserRole, string> = {
  admin: "bg-red-100 text-red-700 border-red-200",
  staff: "bg-blue-100 text-blue-700 border-blue-200",
  coach: "bg-purple-100 text-purple-700 border-purple-200",
  worker: "bg-emerald-100 text-emerald-700 border-emerald-200",
};

const UPDATE_ERROR_LABELS: Record<string, string> = {
  "cannot-remove-own-admin": "본인 계정의 관리자 역할은 제거할 수 없습니다.",
  "invalid-name": "이름이 올바르지 않습니다.",
  "invalid-roles": "역할을 1개 이상 선택해주세요.",
};

/** 활성/비활성 토글 스위치 — 켜짐(초록)=활성. */
function ActiveSwitch({ checked, onToggle }: { checked: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={checked ? "계정 비활성화" : "계정 활성화"}
      title={checked ? "활성 — 클릭하면 비활성화" : "비활성 — 클릭하면 활성화"}
      onClick={onToggle}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
        checked ? "bg-emerald-500" : "bg-gray-300"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-[18px]" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

/**
 * 계정 목록 한 행 — 활성/비활성 목록이 공유한다.
 * 역할 배지를 클릭하면 인라인 역할 편집이 열리고, 우측에 수정(연필)·비밀번호
 * 초기화(열쇠) 아이콘과 활성 스위치가 있다.
 */
function AccountRow({
  account,
  onEdit,
  onResetPassword,
  onToggleActive,
  onSaveRoles,
}: {
  account: AppUser;
  onEdit: () => void;
  onResetPassword: () => void;
  onToggleActive: () => void;
  onSaveRoles: (roles: UserRole[]) => Promise<boolean>;
}) {
  const [editingRoles, setEditingRoles] = useState(false);
  const [roleDraft, setRoleDraft] = useState<UserRole[]>([]);
  const [savingRoles, setSavingRoles] = useState(false);

  const openRoleEditor = () => {
    setRoleDraft(getUserRoles(account));
    setEditingRoles(true);
  };

  const toggleDraftRole = (role: UserRole) =>
    setRoleDraft((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]));

  const handleSaveRoles = async () => {
    setSavingRoles(true);
    try {
      if (await onSaveRoles(roleDraft)) setEditingRoles(false);
    } finally {
      setSavingRoles(false);
    }
  };

  return (
    <li
      className={`px-4 py-3 transition-colors ${
        account.isActive ? "bg-card hover:bg-muted/30" : "bg-muted/30"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className={`flex items-center gap-3 min-w-0 ${account.isActive ? "" : "opacity-60"}`}>
          <div
            className={`w-8 h-8 rounded-full flex items-center justify-center font-medium text-sm shrink-0 ${
              account.isActive ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
            }`}
          >
            {account.name.charAt(0)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={onEdit}
                className={`text-sm font-medium text-foreground truncate hover:text-primary hover:underline ${
                  account.isActive ? "" : "line-through"
                }`}
                title="계정 수정"
              >
                {account.name}
              </button>
              {getUserRoles(account).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={openRoleEditor}
                  title="역할 수정"
                  className={`text-xs px-1.5 py-0.5 rounded border font-medium transition-shadow hover:ring-2 hover:ring-primary/30 ${ROLE_BADGES[r]}`}
                >
                  {ROLE_LABELS[r]}
                </button>
              ))}
            </div>
            <span className="text-xs text-muted-foreground">{account.loginId}</span>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={onEdit}
            aria-label="계정 수정"
            title="계정 수정"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-primary hover:bg-secondary transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
          </button>
          <button
            onClick={onResetPassword}
            aria-label="비밀번호 초기화"
            title="비밀번호 초기화"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-primary hover:bg-secondary transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
            </svg>
          </button>
          <ActiveSwitch checked={account.isActive} onToggle={onToggleActive} />
        </div>
      </div>

      {/* 인라인 역할 편집 — 역할 배지 클릭으로 열림 */}
      {editingRoles && (
        <div className="mt-2 pl-11 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground mr-0.5">역할:</span>
          {ROLES.map((r) => {
            const checked = roleDraft.includes(r);
            return (
              <button
                key={r}
                type="button"
                onClick={() => toggleDraftRole(r)}
                disabled={savingRoles}
                aria-pressed={checked}
                className={`px-2 py-1 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50 ${
                  checked
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground border-border hover:border-primary/50"
                }`}
              >
                {ROLE_LABELS[r]}
              </button>
            );
          })}
          <Button size="sm" onClick={handleSaveRoles} disabled={savingRoles}>
            {savingRoles ? "저장 중..." : "저장"}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setEditingRoles(false)} disabled={savingRoles}>
            취소
          </Button>
        </div>
      )}
    </li>
  );
}

function EditAccountModal({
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

export function AccountList() {
  const [accounts, setAccounts] = useState<AppUser[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [form, setForm] = useState({ name: "", loginId: "", password: "", roles: ["worker"] as UserRole[] });
  const [adding, setAdding] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editTarget, setEditTarget] = useState<AppUser | null>(null);

  // 인원이 많을 때 찾기/축소 — 이름·아이디 검색, 역할 필터, 기본 표시 수 제한, CSV 접기
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<UserRole | "all">("all");
  const [visibleCount, setVisibleCount] = useState(20);
  const [showCsv, setShowCsv] = useState(false);
  const PAGE_SIZE = 20;

  // CSV 업로드 상태
  const [csvPreview, setCSVPreview] = useState<ParsedAccount[]>([]);
  const [csvErrors, setCSVErrors] = useState<ParseError[]>([]);
  const [csvImporting, setCSVImporting] = useState(false);

  // 비밀번호 재설정 상태
  const [resetPasswordState, setResetPasswordState] = useState<{
    isOpen: boolean;
    selectedUid: string | null;
    selectedName: string | null;
    newPassword: string | null;
    isLoading: boolean;
  }>({
    isOpen: false,
    selectedUid: null,
    selectedName: null,
    newPassword: null,
    isLoading: false,
  });

  useEffect(() => subscribeAllUsers(setAccounts), []);
  useEffect(() => subscribeClients(setClients), []);

  const handleCSVFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const existingIds = accounts.map((a) => a.loginId);
      const { valid, errors } = parseAccountsFromCSV(text, existingIds);
      setCSVPreview(valid);
      setCSVErrors(errors);

      if (errors.length === 0 && valid.length > 0) {
        toast.success(`${valid.length}개의 계정이 준비되었습니다.`);
      }
    } catch {
      toast.error("CSV 파일을 읽을 수 없습니다.");
    }
  };

  const handleCSVImport = async () => {
    if (csvPreview.length === 0) {
      toast.error("가져올 계정이 없습니다.");
      return;
    }
    setCSVImporting(true);
    let successCount = 0;
    const failedItems: { account: ParsedAccount; error: string }[] = [];

    for (const account of csvPreview) {
      try {
        await createAccount(account.loginId, account.password, account.name, account.roles);

        successCount++;
      } catch (err) {
        failedItems.push({
          account,
          error: err instanceof Error ? err.message : "오류 발생",
        });
      }
    }

    setCSVImporting(false);
    setCSVPreview([]);
    setCSVErrors([]);
    (document.querySelector('input[type="file"]') as HTMLInputElement).value = "";

    toast.success(`${successCount}개의 계정이 생성되었습니다.`);
    if (failedItems.length > 0) {
      toast.error(`${failedItems.length}개의 계정 생성에 실패했습니다.`);
    }
  };

  const downloadTemplate = () => {
    const template = generateAccountTemplate();
    const blob = new Blob([template], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "account_template.csv";
    link.click();
  };

  const handleAdd = async () => {
    if (!form.name || !form.loginId || !form.password) {
      toast.error("이름, 아이디, 비밀번호를 모두 입력해주세요.");
      return;
    }
    if (form.roles.length === 0) {
      toast.error("역할을 1개 이상 선택해주세요.");
      return;
    }
    setAdding(true);
    try {
      await createAccount(form.loginId, form.password, form.name, form.roles);

      setForm({ name: "", loginId: "", password: "", roles: ["worker"] });
      setShowAddForm(false);
      toast.success("계정이 생성됐습니다.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "오류 발생");
    } finally {
      setAdding(false);
    }
  };

  const toggleFormRole = (role: UserRole) => {
    setForm((f) => ({
      ...f,
      roles: f.roles.includes(role) ? f.roles.filter((r) => r !== role) : [...f.roles, role],
    }));
  };

  const handleToggle = async (uid: string, currentActive: boolean) => {
    try {
      await toggleUserActive(uid, !currentActive);

      toast.success(!currentActive ? "활성화됐습니다." : "비활성화됐습니다.");
    } catch {
      toast.error("변경 중 오류가 발생했습니다.");
    }
  };

  // 인라인 역할 편집 저장 (역할 배지 클릭 → AccountRow) — 성공 여부를 반환해 편집창을 닫는다.
  const handleSaveRoles = async (account: AppUser, roles: UserRole[]): Promise<boolean> => {
    if (roles.length === 0) {
      toast.error("역할을 1개 이상 선택해주세요.");
      return false;
    }
    try {
      await updateAccount(account.uid, { roles });
      toast.success("역할이 수정됐습니다.");
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "수정 실패";
      toast.error(UPDATE_ERROR_LABELS[msg] ?? msg);
      return false;
    }
  };

  const [resolvingUid, setResolvingUid] = useState<string | null>(null);
  // 승인 전에 관리자가 조정한 역할(가입은 항상 worker로 신청됨). 미조정 시 신청 역할 그대로.
  const [pendingRoles, setPendingRoles] = useState<Record<string, UserRole[]>>({});

  const rolesForPending = (account: AppUser): UserRole[] =>
    pendingRoles[account.uid] ?? getUserRoles(account);

  const togglePendingRole = (account: AppUser, role: UserRole) =>
    setPendingRoles((prev) => {
      const current = prev[account.uid] ?? getUserRoles(account);
      const next = current.includes(role) ? current.filter((r) => r !== role) : [...current, role];
      return { ...prev, [account.uid]: next };
    });

  const handleResolveSignup = async (account: AppUser, action: "approve" | "reject") => {
    if (action === "reject" && !confirm(`${account.name}(${account.loginId})님의 가입 신청을 거절하시겠습니까?\n계정이 삭제되며, 같은 아이디로 다시 신청할 수 있습니다.`)) {
      return;
    }
    const roles = rolesForPending(account);
    if (action === "approve" && roles.length === 0) {
      toast.error("역할을 1개 이상 선택해주세요.");
      return;
    }
    setResolvingUid(account.uid);
    try {
      await resolveSignupRequest(account.uid, action, action === "approve" ? roles : undefined);
      toast.success(action === "approve" ? `${account.name}님의 가입을 승인했습니다.` : "가입 신청을 거절했습니다.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "처리 중 오류가 발생했습니다.");
    } finally {
      setResolvingUid(null);
    }
  };

  const handleResetPasswordClick = (uid: string, name: string) => {
    setResetPasswordState({
      isOpen: true,
      selectedUid: uid,
      selectedName: name,
      newPassword: null,
      isLoading: false,
    });
  };

  const handleConfirmResetPassword = async () => {
    if (!resetPasswordState.selectedUid) return;

    setResetPasswordState((s) => ({ ...s, isLoading: true }));
    try {
      const newPassword = await resetAccountPassword(resetPasswordState.selectedUid);
      setResetPasswordState((s) => ({ ...s, newPassword, isLoading: false }));
      toast.success("비밀번호가 재설정되었습니다.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "비밀번호 재설정에 실패했습니다.");
      setResetPasswordState((s) => ({ ...s, isLoading: false }));
    }
  };

  const handleCopyPassword = () => {
    if (resetPasswordState.newPassword) {
      navigator.clipboard.writeText(resetPasswordState.newPassword);
      toast.success("비밀번호가 복사되었습니다.");
    }
  };

  const handleClosePasswordReset = () => {
    setResetPasswordState({
      isOpen: false,
      selectedUid: null,
      selectedName: null,
      newPassword: null,
      isLoading: false,
    });
  };

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  // 검색·역할 필터
  const normalizedQuery = query.trim().toLowerCase();
  const isFiltering = normalizedQuery.length > 0 || roleFilter !== "all";
  const matchesFilter = (a: AppUser) => {
    if (roleFilter !== "all" && !getUserRoles(a).includes(roleFilter)) return false;
    if (normalizedQuery && !`${a.name} ${a.loginId}`.toLowerCase().includes(normalizedQuery)) return false;
    return true;
  };
  // 가입 승인 대기 계정은 활성/비활성 목록과 분리해 별도 섹션으로 보여준다.
  const isPending = (a: AppUser) => a.approvalStatus === "pending";
  const pendingAccounts = accounts.filter(isPending);
  const totalActiveAll = accounts.filter((a) => a.isActive && !isPending(a)).length;
  const activeAccounts = accounts.filter((a) => a.isActive && !isPending(a) && matchesFilter(a));
  const inactiveAccounts = accounts.filter((a) => !a.isActive && !isPending(a) && matchesFilter(a));
  const visibleActive = activeAccounts.slice(0, visibleCount);
  const hiddenActiveCount = activeAccounts.length - visibleActive.length;

  // 검색/필터가 바뀌면 다시 처음부터(20명) 보여준다
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [normalizedQuery, roleFilter]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <SettingsPanelHeader
        title="계정 관리"
        description={`총 ${accounts.length}개 계정 (활성 ${totalActiveAll}명${pendingAccounts.length > 0 ? `, 승인 대기 ${pendingAccounts.length}명` : ""})`}
        actions={
          <Button size="sm" onClick={() => setShowAddForm(!showAddForm)}>
            {showAddForm ? "취소" : "+ 계정 추가"}
          </Button>
        }
      />

      {/* Add Form */}
      {showAddForm && (
        <div className="bg-muted/50 rounded-xl p-4 space-y-4 border border-border">
          <p className="text-sm font-medium text-foreground">새 계정 추가</p>
          <div className="grid grid-cols-2 gap-3">
            <input
              placeholder="이름"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              className="settings-input"
            />
            <input
              placeholder="아이디"
              value={form.loginId}
              onChange={(e) => set("loginId", e.target.value)}
              className="settings-input"
            />
            <input
              type="password"
              placeholder="비밀번호 (6자 이상)"
              value={form.password}
              onChange={(e) => set("password", e.target.value)}
              className="settings-input"
            />
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground mb-1.5">역할 (여러 개 선택 가능 — 예: 주거코치 + 지원인력 겸직)</p>
            <div className="flex flex-wrap gap-2">
              {ROLES.map((r) => {
                const checked = form.roles.includes(r);
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => toggleFormRole(r)}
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
          <p className="text-xs text-muted-foreground">
            입력한 비밀번호는 <span className="font-medium text-foreground">임시 비밀번호</span>입니다. 사용자가 첫 로그인 시 직접 변경합니다.
          </p>
          <Button size="sm" onClick={handleAdd} disabled={adding}>
            {adding ? "생성 중..." : "계정 생성"}
          </Button>
        </div>
      )}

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
      <div className="mt-2 bg-primary/5 rounded-xl p-4 space-y-3 border border-primary/20">
        <div className="flex items-center justify-end">
          <button
            onClick={downloadTemplate}
            className="text-xs text-primary hover:underline font-medium"
          >
            템플릿 다운로드
          </button>
        </div>
        <input
          type="file"
          accept=".csv"
          onChange={handleCSVFileSelect}
          className="settings-input text-sm file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:bg-primary file:text-primary-foreground file:text-xs file:font-medium file:cursor-pointer"
        />

        {/* Errors */}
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

        {/* Preview */}
        {csvPreview.length > 0 && (
          <div className="bg-card border border-border rounded-lg p-3 max-h-40 overflow-y-auto">
            <p className="text-xs font-medium text-foreground mb-2">{csvPreview.length}개 계정 준비됨:</p>
            <table className="text-xs w-full">
              <thead className="border-b">
                <tr className="text-muted-foreground">
                  <th className="px-2 py-1 text-left">이름</th>
                  <th className="px-2 py-1 text-left">아이디</th>
                  <th className="px-2 py-1 text-left">역할</th>
                </tr>
              </thead>
              <tbody>
                {csvPreview.map((a, i) => (
                  <tr key={i} className="border-b border-border/50">
                    <td className="px-2 py-1.5">{a.name}</td>
                    <td className="px-2 py-1.5 text-muted-foreground">{a.loginId}</td>
                    <td className="px-2 py-1.5">{formatRoleLabels(a.roles)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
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
                (document.querySelector('input[type="file"]') as HTMLInputElement).value = "";
              }}
            >
              취소
            </Button>
          </div>
        )}
      </div>
      )}
      </div>

      {/* 찾기: 이름·아이디 검색 + 역할 필터 */}
      <div className="space-y-2">
        <div className="relative">
          <svg
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"
            fill="none" stroke="currentColor" viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
          </svg>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="이름 또는 아이디 검색"
            aria-label="계정 검색"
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
        <div className="flex flex-wrap gap-1.5">
          {(["all", ...ROLES] as const).map((r) => {
            const selected = roleFilter === r;
            return (
              <button
                key={r}
                onClick={() => setRoleFilter(r)}
                className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                  selected
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground border-border hover:border-primary/50"
                }`}
              >
                {r === "all" ? "전체" : ROLE_LABELS[r]}
              </button>
            );
          })}
        </div>
      </div>

      {/* 가입 승인 대기 (회원가입 신청) */}
      {pendingAccounts.length > 0 && (
        <div>
          <h4 className="settings-label mb-2">가입 승인 대기 ({pendingAccounts.length})</h4>
          <ul className="divide-y divide-amber-200 rounded-xl border border-amber-300 bg-amber-50/50 overflow-hidden">
            {pendingAccounts.map((a) => (
              <li key={a.uid} className="px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center text-amber-700 font-medium text-sm shrink-0">
                      {a.name.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <span className="text-sm font-medium text-foreground truncate block">{a.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {a.loginId} · 신청 {new Date(a.createdAt).toLocaleDateString("ko-KR")}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      onClick={() => handleResolveSignup(a, "approve")}
                      disabled={resolvingUid === a.uid}
                    >
                      {resolvingUid === a.uid ? "처리 중..." : "승인"}
                    </Button>
                    <button
                      onClick={() => handleResolveSignup(a, "reject")}
                      disabled={resolvingUid === a.uid}
                      className="text-xs text-destructive/70 hover:text-destructive disabled:opacity-50 transition-colors"
                    >
                      거절
                    </button>
                  </div>
                </div>
                {/* 승인할 역할 — 가입은 지원인력으로 신청되므로 필요 시 여기서 조정 후 승인 */}
                <div className="flex flex-wrap items-center gap-1.5 pl-11">
                  <span className="text-xs text-muted-foreground mr-0.5">승인할 역할:</span>
                  {ROLES.map((r) => {
                    const checked = rolesForPending(a).includes(r);
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => togglePendingRole(a, r)}
                        disabled={resolvingUid === a.uid}
                        aria-pressed={checked}
                        className={`px-2 py-1 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50 ${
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
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Active Accounts */}
      <div>
        <h4 className="settings-label mb-2">
          활성 계정 ({activeAccounts.length}{isFiltering ? ` / ${totalActiveAll}` : ""})
        </h4>
        <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden">
          {visibleActive.map((a) => (
            <AccountRow
              key={a.uid}
              account={a}
              onEdit={() => setEditTarget(a)}
              onResetPassword={() => handleResetPasswordClick(a.uid, a.name)}
              onToggleActive={() => handleToggle(a.uid, a.isActive)}
              onSaveRoles={(roles) => handleSaveRoles(a, roles)}
            />
          ))}
          {activeAccounts.length === 0 && (
            <li className="px-4 py-8 text-sm text-muted-foreground text-center">
              {isFiltering ? "검색 결과가 없습니다." : "활성 계정이 없습니다."}
            </li>
          )}
        </ul>
        {hiddenActiveCount > 0 && (
          <button
            onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
            className="mt-2 w-full text-sm text-primary hover:text-primary/80 font-medium py-2 rounded-lg border border-border hover:bg-muted transition-colors"
          >
            더 보기 ({hiddenActiveCount}명 더)
          </button>
        )}
      </div>

      {/* Inactive Accounts */}
      {inactiveAccounts.length > 0 && (
        <div>
          <h4 className="settings-label mb-2">비활성 계정 ({inactiveAccounts.length})</h4>
          <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {inactiveAccounts.map((a) => (
              <AccountRow
                key={a.uid}
                account={a}
                onEdit={() => setEditTarget(a)}
                onResetPassword={() => handleResetPasswordClick(a.uid, a.name)}
                onToggleActive={() => handleToggle(a.uid, a.isActive)}
                onSaveRoles={(roles) => handleSaveRoles(a, roles)}
              />
            ))}
          </ul>
        </div>
      )}

      {/* Edit Account Modal */}
      {editTarget && (
        <EditAccountModal
          account={editTarget}
          clients={clients}
          onClose={() => setEditTarget(null)}
          onResetPassword={() => {
            const target = editTarget;
            setEditTarget(null);
            handleResetPasswordClick(target.uid, target.name);
          }}
        />
      )}

      {/* Password Reset Modal */}
      {resetPasswordState.isOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-card rounded-2xl shadow-xl border border-border p-6 max-w-sm w-full">
            {resetPasswordState.newPassword ? (
              <>
                {/* Success State */}
                <h3 className="text-lg font-semibold text-foreground mb-4">비밀번호 재설정 완료</h3>
                <p className="text-sm text-muted-foreground mb-4">
                  <span className="font-medium text-foreground">{resetPasswordState.selectedName}</span>님의 임시 비밀번호가 생성되었습니다.
                </p>
                <div className="bg-muted rounded-lg p-4 mb-4">
                  <p className="text-xs text-muted-foreground mb-1">임시 비밀번호</p>
                  <div className="flex items-center gap-2">
                    <code className="text-sm font-mono font-bold text-foreground flex-1">
                      {resetPasswordState.newPassword}
                    </code>
                    <button
                      onClick={handleCopyPassword}
                      className="text-xs px-3 py-1.5 bg-primary text-primary-foreground rounded hover:bg-primary/90 transition-colors"
                    >
                      복사
                    </button>
                  </div>
                </div>
                <p className="text-xs text-destructive/70 mb-4">
                  ⚠️ 이 비밀번호를 사용자에게 전달하신 후 창을 닫으세요. 사용자는 다음 로그인 시 비밀번호를 직접 변경해야 합니다.
                </p>
                <button
                  onClick={handleClosePasswordReset}
                  className="w-full px-4 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:bg-primary/90 transition-colors"
                >
                  닫기
                </button>
              </>
            ) : (
              <>
                {/* Confirmation State */}
                <h3 className="text-lg font-semibold text-foreground mb-4">비밀번호 재설정</h3>
                <p className="text-sm text-muted-foreground mb-6">
                  <span className="font-medium text-foreground">{resetPasswordState.selectedName}</span>님의 비밀번호를 재설정하시겠습니까?
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={handleConfirmResetPassword}
                    disabled={resetPasswordState.isLoading}
                    className="flex-1 px-4 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {resetPasswordState.isLoading ? "처리 중..." : "확인"}
                  </button>
                  <button
                    onClick={handleClosePasswordReset}
                    disabled={resetPasswordState.isLoading}
                    className="flex-1 px-4 py-2.5 bg-muted text-foreground rounded-lg text-sm font-semibold hover:bg-muted/80 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    취소
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
