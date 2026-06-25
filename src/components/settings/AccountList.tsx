"use client";
import { useEffect, useState } from "react";
import { subscribeAllUsers, createAccount, updateAccount, toggleUserActive, resetAccountPassword } from "@/services/settings.service";
import { ROLE_LABELS, formatRoleLabels } from "@/constants";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { getUserRoles } from "@/utils/roles";
import { parseAccountsFromCSV, generateAccountTemplate, type ParsedAccount, type ParseError } from "@/utils/csv-parser";
import toast from "react-hot-toast";
import type { AppUser, UserRole } from "@/types";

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

function EditAccountModal({
  account,
  onClose,
  onResetPassword,
}: {
  account: AppUser;
  onClose: () => void;
  onResetPassword: () => void;
}) {
  const [name, setName] = useState(account.name);
  const [roles, setRoles] = useState<UserRole[]>(getUserRoles(account));
  const [saving, setSaving] = useState(false);

  const toggleRole = (r: UserRole) =>
    setRoles((prev) => (prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r]));

  const handleSave = async () => {
    if (!name.trim()) { toast.error("이름을 입력해주세요."); return; }
    if (roles.length === 0) { toast.error("역할을 1개 이상 선택해주세요."); return; }
    setSaving(true);
    try {
      await updateAccount(account.uid, { name: name.trim(), roles });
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
  const [form, setForm] = useState({ name: "", loginId: "", password: "", roles: ["worker"] as UserRole[] });
  const [adding, setAdding] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editTarget, setEditTarget] = useState<AppUser | null>(null);
  // 계정이 많을 때(예: 150명): 검색 + 역할 필터 + 기본 30명 축소
  const [accQuery, setAccQuery] = useState("");
  const [accRole, setAccRole] = useState<UserRole | "all">("all");
  const [accLimit, setAccLimit] = useState(30);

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

  const activeAccounts = accounts.filter(a => a.isActive);
  const inactiveAccounts = accounts.filter(a => !a.isActive);

  const filteredActive = activeAccounts.filter((a) => {
    if (accRole !== "all" && !getUserRoles(a).includes(accRole)) return false;
    const q = accQuery.trim().toLowerCase();
    return !q || a.name.toLowerCase().includes(q) || a.loginId.toLowerCase().includes(q);
  });
  const displayedActive = filteredActive.slice(0, accLimit);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold text-foreground">계정 관리</h3>
          <p className="text-sm text-muted-foreground mt-0.5">
            총 {accounts.length}개 계정 (활성 {activeAccounts.length}명)
          </p>
        </div>
        <Button size="sm" onClick={() => setShowAddForm(!showAddForm)}>
          {showAddForm ? "취소" : "+ 계정 추가"}
        </Button>
      </div>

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

      {/* CSV Upload */}
      <div className="bg-primary/5 rounded-xl p-4 space-y-3 border border-primary/20">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            <span className="text-sm font-medium text-foreground">CSV 일괄 등록</span>
          </div>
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

      {/* Active Accounts */}
      <div>
        <div className="flex items-center justify-between mb-2 gap-2">
          <h4 className="settings-label">활성 계정 ({activeAccounts.length})</h4>
          {(accQuery || accRole !== "all") && <span className="text-xs text-muted-foreground">{filteredActive.length}명</span>}
        </div>
        <div className="relative mb-2">
          <svg className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
          </svg>
          <input value={accQuery} onChange={(e) => { setAccQuery(e.target.value); setAccLimit(30); }} placeholder="이름 또는 아이디로 검색" aria-label="계정 검색" className="settings-input pl-9" />
        </div>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {(["all", "admin", "staff", "coach", "worker"] as const).map((r) => (
            <button
              key={r}
              onClick={() => { setAccRole(r); setAccLimit(30); }}
              className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                accRole === r ? "bg-primary text-primary-foreground border-primary" : "bg-white/60 text-muted-foreground border-white/60 hover:text-foreground"
              }`}
            >
              {r === "all" ? "전체" : ROLE_LABELS[r]}
            </button>
          ))}
        </div>
        <ul className="divide-y divide-white/50 rounded-2xl border border-white/60 overflow-hidden">
          {displayedActive.map((a) => (
            <li key={a.uid} className="flex items-center justify-between px-4 py-3 bg-white/50 hover:bg-white/80 transition-colors">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary font-medium text-sm shrink-0">
                  {a.name.charAt(0)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      onClick={() => setEditTarget(a)}
                      className="text-sm font-medium text-foreground truncate hover:text-primary hover:underline"
                      title="계정 수정"
                    >
                      {a.name}
                    </button>
                    {getUserRoles(a).map((r) => (
                      <span key={r} className={`text-xs px-1.5 py-0.5 rounded border font-medium ${ROLE_BADGES[r]}`}>
                        {ROLE_LABELS[r]}
                      </span>
                    ))}
                  </div>
                  <span className="text-xs text-muted-foreground">{a.loginId}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => setEditTarget(a)}
                  className="text-xs text-primary hover:underline transition-colors"
                >
                  수정
                </button>
                <button
                  onClick={() => handleToggle(a.uid, a.isActive)}
                  className="text-xs text-destructive/70 hover:text-destructive transition-colors"
                >
                  비활성화
                </button>
              </div>
            </li>
          ))}
          {filteredActive.length === 0 && (
            <li className="px-4 py-8 text-sm text-muted-foreground text-center">{accQuery || accRole !== "all" ? "검색 결과가 없습니다" : "활성 계정이 없습니다."}</li>
          )}
        </ul>
        {filteredActive.length > displayedActive.length && (
          <button onClick={() => setAccLimit((n) => n + 30)} className="mt-2 w-full py-2.5 text-sm font-medium text-primary rounded-xl border border-white/60 bg-white/50 hover:bg-white/70 transition-colors">
            {filteredActive.length - displayedActive.length}명 더보기
          </button>
        )}
      </div>

      {/* Inactive Accounts */}
      {inactiveAccounts.length > 0 && (
        <div>
          <h4 className="settings-label mb-2">비활성 계정 ({inactiveAccounts.length})</h4>
          <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {inactiveAccounts.map((a) => (
              <li key={a.uid} className="flex items-center justify-between px-4 py-3 bg-muted/30">
                <div className="flex items-center gap-3 min-w-0 opacity-60">
                  <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center text-muted-foreground font-medium text-sm shrink-0">
                    {a.name.charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setEditTarget(a)}
                        className="text-sm font-medium text-foreground truncate line-through hover:text-primary"
                        title="계정 수정"
                      >
                        {a.name}
                      </button>
                      <span className="text-xs px-1.5 py-0.5 rounded border bg-muted text-muted-foreground font-medium">
                        {formatRoleLabels(getUserRoles(a))}
                      </span>
                    </div>
                    <span className="text-xs text-muted-foreground">{a.loginId}</span>
                  </div>
                </div>
                <button
                  onClick={() => handleToggle(a.uid, a.isActive)}
                  className="text-xs text-emerald-600 hover:text-emerald-700 transition-colors shrink-0"
                >
                  활성화
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Edit Account Modal */}
      {editTarget && (
        <EditAccountModal
          account={editTarget}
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
